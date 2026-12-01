// ==================== PAYMENT CONTROLLER WITH QR CODE ====================
// File: controller/Payment.controller.js

const { errorResponse, successResponse } = require("../helper/response.helper");
const { SOMETHING_WENT_WRONG }           = require("../helper/message.helper");
const CCAvenue                           = require("../utils/ccavenue");
const { OrderDetailsSchema,
        ShoppingCardSchema,
        CoupenSchema: Coupon }           = require("./models_import");
const { findUserIdByEmail }              = require('../utils/Finduserbyemail');
const mongoose                           = require("mongoose");
const QRCode                             = require('qrcode');
require("dotenv").config();

// ==================== UTILITIES ====================

const getEnv = (key, defaultValue = '') => {
  const value = process.env[key];
  return (value && typeof value === 'string') ? value.trim() : defaultValue;
};

const generatePaymentQRCode = async (orderData, encryptedData, accessCode) => {
  try {
    const { invoice_no }   = orderData;
    const BACKEND_BASE_URL = getEnv('BACKEND_BASE_URL', 'https://printe.in');
    const qrPaymentUrl     = `${BACKEND_BASE_URL}/api/payment/qr-redirect/${invoice_no}`;

    const qrCodeDataUrl = await QRCode.toDataURL(qrPaymentUrl, {
      errorCorrectionLevel: 'H',
      type:    'image/png',
      quality: 0.92,
      margin:  1,
      width:   300,
      color:   { dark: '#000000', light: '#FFFFFF' },
    });

    console.log(`✓ QR Code generated: ${qrPaymentUrl}`);
    return {
      qr_code:        qrCodeDataUrl,
      qr_url:         qrPaymentUrl,
      encrypted_data: encryptedData,
      access_code:    accessCode,
      generated_at:   new Date(),
    };
  } catch (error) {
    console.error('✗ QR generation error:', error);
    throw new Error('QR code generation failed: ' + error.message);
  }
};

const getGatewayUrl = () => {
  if (process.env.CCA_GATEWAY_URL && process.env.CCA_GATEWAY_URL.trim()) {
    return process.env.CCA_GATEWAY_URL.trim();
  }
  const isProduction = getEnv('NODE_ENV') === 'production';
  return isProduction
    ? 'https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction'
    : 'https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction';
};

const validateCCAvenueCredentials = () => {
  const CCA_MERCHANT_ID = getEnv('CCA_MERCHANT_ID');
  const CCA_WORKING_KEY = getEnv('CCA_WORKING_KEY');
  const CCA_ACCESS_CODE = getEnv('CCA_ACCESS_CODE');

  if (!CCA_MERCHANT_ID || !CCA_WORKING_KEY || !CCA_ACCESS_CODE) {
    return { valid: false, error: 'Payment gateway not configured', credentials: null };
  }
  return {
    valid: true,
    error: null,
    credentials: {
      merchantId: CCA_MERCHANT_ID,
      workingKey: CCA_WORKING_KEY,
      accessCode: CCA_ACCESS_CODE,
    },
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// Helper: delete cart items after a successful order save.
//
// Strategy (first match wins):
//   1. Explicit cart item _ids sent by frontend  → delete only those rows
//   2. Logged-in user_id                         → delete all rows for that user
//   3. Guest guestId                             → delete all rows for that guest
//
// This helper never throws — cart clearing must never block the order response.
// ─────────────────────────────────────────────────────────────────────────────
const clearCartAfterOrder = async ({ userId = null, guestId = null, cartItemIds = [], giveawayCoupon = null }) => {
  try {
    const deleteQueries = [];

    // 1. Delete by explicit cart item IDs
    if (Array.isArray(cartItemIds) && cartItemIds.length > 0) {
      const validObjectIds = cartItemIds
        .map(id => mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : null)
        .filter(Boolean);
      if (validObjectIds.length > 0) {
        deleteQueries.push({ _id: { $in: validObjectIds } });
      }
    }

    // 2. Delete by user_id
    if (userId) {
      const userOid = mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : userId;
      deleteQueries.push({ user_id: userOid });
      deleteQueries.push({ user_id: String(userId) });
    }

    // 3. Delete by guestId
    if (guestId) {
      deleteQueries.push({ guest_id: guestId });
    }

    // 4. If giveaway coupon was used, delete any Phone Stand giveaway item
    if (giveawayCoupon) {
      deleteQueries.push({ giveaway_coupon: String(giveawayCoupon).trim() });
      deleteQueries.push({ "phone_stand_details.coupon_code": String(giveawayCoupon).trim() });
    }

    if (deleteQueries.length > 0) {
      const res = await ShoppingCardSchema.deleteMany({ $or: deleteQueries });
      console.log(`✓ [Cart] Cleared ${res.deletedCount} cart item(s) after successful order`);
    }
  } catch (err) {
    console.error('[Cart] Failed to clear cart after order:', err.message);
  }
};

// ==================== CREATE PAYMENT ORDER ====================

const createPaymentOrder = async (req, res) => {
  try {
    const {
      amount,
      order_id,
      currency            = "INR",
      billing_name,
      billing_email,
      billing_tel,
      cart_items,
      delivery_address,
      delivery_charges    = 0,
      branding_charges    = 0,
      free_delivery       = false,
      user_id,
      guestId,                        // ← guest identifier sent by frontend
      cart_item_ids       = [],       // ← optional: specific cart row _ids to delete
      gst_no,
      coupon,
      subtotal,
      tax_amount,
      discount_amount,
      total_amount,
      payment_type,
      total_before_discount,
      created_by          = "customer",
      photo_frame_details,
    } = req.body;

    console.log('='.repeat(60));
    console.log('Creating payment order:', { billing_email, amount, timestamp: new Date().toISOString() });

    // ── Validate required fields ──────────────────────────────────────────────
    const requiredFields = ['amount', 'billing_name', 'billing_email', 'billing_tel', 'cart_items', 'delivery_address'];
    const missingFields  = requiredFields.filter(f => !req.body[f]);
    if (missingFields.length > 0) return errorResponse(res, `Missing: ${missingFields.join(', ')}`);

    let numericAmount = parseFloat(amount);
    if (isNaN(numericAmount) || numericAmount < 0) return errorResponse(res, "Invalid amount");

    // ── CCAvenue credentials ──────────────────────────────────────────────────
    const credentialCheck = validateCCAvenueCredentials();
    if (!credentialCheck.valid) return errorResponse(res, credentialCheck.error);

    const { merchantId, workingKey, accessCode } = credentialCheck.credentials;
    const FRONTEND_BASE_URL = getEnv('FRONTEND_BASE_URL', 'https://printe.in');
    const BACKEND_BASE_URL  = getEnv('BACKEND_BASE_URL',  'https://printe.in');
    const gatewayUrl        = getGatewayUrl();
    const finalOrderId      = order_id || `PRINTE${Date.now()}${Math.floor(Math.random() * 1000)}`;

    // ── Resolve user_id: body value → email lookup ────────────────────────────
    let resolvedUserId = user_id || null;
    if (!resolvedUserId && billing_email) {
      resolvedUserId = await findUserIdByEmail(billing_email);
    }

    // ── Process cart items ────────────────────────────────────────────────────
    const processedCartItems = Array.isArray(cart_items)
      ? cart_items.map(item => ({
          product_id:          item.product_id   || item.id   || '',
          product_name:        item.product_name || item.name || 'Product',
          quantity:            parseInt(item.quantity || item.product_quantity) || 1,
          mrp_price:           parseFloat(item.mrp_price || item.MRP_price || 0),
          price:               parseFloat(item.price || item.final_total_withoutGst || item.final_total) || 0,
          image:               item.image  || item.product_image || '',
          size:                item.size   || '',
          color:               item.color  || '',
          notes:               item.notes  || '',
          photo_frame_details: item.photo_frame_details || null,
          is_photobook:        Boolean(item.is_photobook || item.photobook_design_id),
          photobook_design_id: item.photobook_design_id || item.photobook_details?.design_id || null,
          photobook_details:   item.photobook_details || null,
          photobook_design_data: item.photobook_design_data || null,
          product_design_file: item.product_design_file || '',
          final_total:         parseFloat(item.final_total || 0),
          final_total_withoutGst: parseFloat(item.final_total_withoutGst || 0),
          cgst:                item.cgst || 0,
          sgst:                item.sgst || 0,
          customized_name:     item.customized_name || item.phone_stand_details?.customized_name || req.body.customized_name || "",
          customization_name_price: Number(item.customization_name_price) || 0,
          customization_charge: Number(item.customization_charge) || 0,
          giveaway_coupon:     item.giveaway_coupon || req.body.giveaway_coupon || "",
          phone_stand_details: item.phone_stand_details || req.body.phone_stand_details || null,
        }))
      : [];

    // ── Process delivery address ──────────────────────────────────────────────
    const processedDeliveryAddress = {
      name:                  delivery_address.name                  || billing_name  || '',
      email:                 delivery_address.email                 || billing_email || '',
      mobile_number:         delivery_address.mobile_number         || delivery_address.phone || billing_tel || '',
      alternateMobileNumber: delivery_address.alternateMobileNumber || '',
      street:                delivery_address.street                || delivery_address.addressLine1 || delivery_address.address || '',
      city:                  delivery_address.city    || '',
      state:                 delivery_address.state   || '',
      pincode:               delivery_address.pincode || delivery_address.zip || '',
      country:               delivery_address.country || 'India',
      landmark:              delivery_address.landmark || delivery_address.addressLine2 || '',
      address_type:          delivery_address.address_type || 'home',
    };

    // ── Coupon validation and giveaway pricing recalculation ──────────────────
    const couponCodeToValidate =
      coupon?.couponCode ||
      coupon?.code ||
      req.body?.couponCode ||
      req.body?.giveaway_coupon ||
      processedCartItems.find(i => i.giveaway_coupon)?.giveaway_coupon ||
      processedCartItems.find(i => i.phone_stand_details?.coupon_code)?.phone_stand_details?.coupon_code;

    let isGiveawayOrder = false;

    if (couponCodeToValidate) {
      const normalizedCode = String(couponCodeToValidate).trim().toUpperCase();
      const couponDoc = await Coupon.findOne({ code: normalizedCode });
      if (!couponDoc) {
        return errorResponse(res, "Invalid coupon code");
      }
      if (
        !couponDoc.isActive ||
        (couponDoc.usageLimit !== null && couponDoc.usedCount >= couponDoc.usageLimit) ||
        ((couponDoc.singleUse || couponDoc.usageLimit === 1 || couponDoc.is_giveaway || normalizedCode.startsWith('PHONESTAN')) && couponDoc.usedCount > 0)
      ) {
        return errorResponse(res, "This coupon has already been used.");
      }

      // Check if another order already successfully completed with this coupon (e.g. from another device)
      if (couponDoc.singleUse || couponDoc.usageLimit === 1 || couponDoc.is_giveaway || normalizedCode.startsWith('PHONESTAN')) {
        const alreadyUsedOrder = await OrderDetailsSchema.findOne({
          $or: [
            { giveaway_coupon: normalizedCode },
            { "phone_stand_details.coupon_code": normalizedCode },
            { "cart_items.giveaway_coupon": normalizedCode },
            { "coupon.code": normalizedCode },
          ],
          payment_status: { $in: ["completed", "success"] },
          order_status: { $nin: ["cancelled", "Aborted"] }
        });

        if (alreadyUsedOrder) {
          await Coupon.updateOne(
            { code: normalizedCode },
            { $set: { isActive: false, usedCount: Math.max(couponDoc.usedCount, 1) } }
          );
          return errorResponse(res, "This coupon has already been used.");
        }
      }

      const is100PercentOff = Boolean(
        couponDoc.is_giveaway ||
        (couponDoc.discountType === 'percentage' && Number(couponDoc.Customer_discountValue) === 100)
      );

      if (is100PercentOff) {
        isGiveawayOrder = true;
        // Enforce ₹0 for 100% off giveaway product and customization
        processedCartItems.forEach(i => {
          if (
            i.giveaway_coupon ||
            String(i.product_code).toUpperCase() === 'PS0511' ||
            String(i.product_name).toLowerCase().includes('phone stand') ||
            String(i.product_name).toLowerCase().includes('mobile stand') ||
            couponDoc.is_giveaway
          ) {
            i.price = 0;
            i.mrp_price = 0;
          }
        });
        const deliveryChargeVal = (couponDoc.discountType === 'shipping' || free_delivery) ? 0 : (parseFloat(delivery_charges) || 0);
        numericAmount = deliveryChargeVal;
      } else if (couponDoc.discountType === 'shipping' || free_delivery) {
        // Waive delivery charges for shipping coupon
        numericAmount = Math.max(0, parseFloat(subtotal || amount) - parseFloat(discount_amount || 0));
      }
    }

    // ── CCAvenue params ───────────────────────────────────────────────────────
    const ccavenueParams = {
      merchant_id:      merchantId,
      order_id:         finalOrderId,
      amount:           numericAmount.toFixed(2),
      currency,
      redirect_url:     `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
      cancel_url:       `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
      language:         'EN',
      billing_name:     (billing_name || '').substring(0, 50),
      billing_email,
      billing_tel:      (billing_tel || '').substring(0, 20),
      billing_address:  (processedDeliveryAddress.street || '').substring(0, 100),
      billing_city:     processedDeliveryAddress.city    || '',
      billing_state:    processedDeliveryAddress.state   || '',
      billing_zip:      processedDeliveryAddress.pincode || '',
      billing_country:  processedDeliveryAddress.country || 'India',
      delivery_name:    (processedDeliveryAddress.name   || '').substring(0, 50),
      delivery_address: (processedDeliveryAddress.street || '').substring(0, 100),
      delivery_city:    processedDeliveryAddress.city    || '',
      delivery_state:   processedDeliveryAddress.state   || '',
      delivery_zip:     processedDeliveryAddress.pincode || '',
      delivery_country: processedDeliveryAddress.country || 'India',
      delivery_tel:     (processedDeliveryAddress.mobile_number || '').substring(0, 20),
      merchant_param1:  resolvedUserId ? resolvedUserId.toString() : '',
      merchant_param2:  '',   // filled after DB save
      merchant_param3:  created_by,
    };

    // ── Encrypt ───────────────────────────────────────────────────────────────
    let encryptedData;
    try {
      encryptedData = new CCAvenue(workingKey).encryptData(ccavenueParams);
      console.log('✓ CCAvenue encryption successful');
    } catch (encryptError) {
      console.error('✗ Encryption error:', encryptError);
      return errorResponse(res, "Payment gateway error");
    }

    // ── Generate QR ───────────────────────────────────────────────────────────
    let qrCodeData = null;
    try {
      qrCodeData = await generatePaymentQRCode({ invoice_no: finalOrderId }, encryptedData, accessCode);
      console.log('✓ QR Code generated');
    } catch (qrError) {
      console.error('✗ QR generation failed (non-fatal):', qrError.message);
    }

    const resolvedCartItemIds = Array.isArray(cart_item_ids) && cart_item_ids.length > 0
      ? cart_item_ids
      : (Array.isArray(cart_items) ? cart_items.map(i => i._id || i.cart_item_id || i.id).filter(Boolean) : []);

    // ── Build order document ──────────────────────────────────────────────────
    const orderData = {
      user_id:               resolvedUserId,
      guest_id:              guestId || null,
      cart_item_ids:         resolvedCartItemIds,
      cart_items:            processedCartItems,
      delivery_address:      processedDeliveryAddress,
      order_status:          "pending payment",
      total_price:           numericAmount,
      DeliveryCharges:       parseFloat(delivery_charges) || 0,
      BrandingCharges:       isGiveawayOrder ? 0 : (parseFloat(branding_charges) || 0),
      FreeDelivery:          !!free_delivery,
      payment_type:          payment_type || "Online Payment",
      invoice_no:            finalOrderId,
      payment_status:        "pending",
      gst_no:                gst_no || "",
      transaction_id:        "",
      payment_id:            "",
      subtotal:              isGiveawayOrder ? 0 : parseFloat(subtotal || numericAmount),
      tax_amount:            isGiveawayOrder ? 0 : parseFloat(tax_amount || 0),
      discount_amount:       parseFloat(discount_amount || 0),
      total_amount:          numericAmount,
      total_before_discount: parseFloat(total_before_discount || numericAmount),
      payment_option:        payment_type || "full",
      created_by,
      photo_frame_details:   photo_frame_details || null,
      customized_name:       req.body.customized_name || processedCartItems.find(i => i.customized_name)?.customized_name || processedCartItems.find(i => i.phone_stand_details?.customized_name)?.phone_stand_details?.customized_name || "",
      customization_name_price: Number(req.body.customization_name_price) || processedCartItems.find(i => i.customization_name_price)?.customization_name_price || 0,
      customization_charge:   Number(req.body.customization_charge) || processedCartItems.find(i => i.customization_charge)?.customization_charge || 0,
      giveaway_coupon:       couponCodeToValidate || req.body.giveaway_coupon || "",
      phone_stand_details:   req.body.phone_stand_details || processedCartItems.find(i => i.phone_stand_details)?.phone_stand_details || (couponCodeToValidate ? {
        coupon_code: couponCodeToValidate,
        customized_name: req.body.customized_name || processedCartItems.find(i => i.customized_name)?.customized_name || processedCartItems.find(i => i.phone_stand_details?.customized_name)?.phone_stand_details?.customized_name || "",
      } : null),
    };

    if (qrCodeData) {
      orderData.payment_qr_code        = qrCodeData.qr_code;
      orderData.payment_qr_url         = qrCodeData.qr_url;
      orderData.qr_code_generated_at   = qrCodeData.generated_at;
      orderData.payment_encrypted_data = qrCodeData.encrypted_data;
      orderData.payment_access_code    = qrCodeData.access_code;
      orderData.payment_gateway_url    = gatewayUrl;
    }

    if (couponCodeToValidate) {
      orderData.coupon = {
        code:            couponCodeToValidate,
        discount_type:   coupon?.discountType || 'percentage',
        discount_value:  coupon?.discountValue || 100,
        discount_amount: coupon?.discountAmount || parseFloat(discount_amount || 0),
        final_amount:    0,
        applied_at:      new Date(),
      };
    }

    // ── Save order to DB ──────────────────────────────────────────────────────
    let savedOrder;
    try {
      savedOrder = await new OrderDetailsSchema(orderData).save();

      // Re-encrypt with the real DB _id in merchant_param2
      ccavenueParams.merchant_param2 = savedOrder._id.toString();
      encryptedData = new CCAvenue(workingKey).encryptData(ccavenueParams);

      await OrderDetailsSchema.findByIdAndUpdate(savedOrder._id, {
        payment_encrypted_data: encryptedData,
      });

      console.log('✓ Order saved to DB:', savedOrder.invoice_no);
    } catch (dbError) {
      console.error('✗ DB save error:', dbError);
      return errorResponse(res, "Failed to create order");
    }

    console.log('✓ Payment order flow complete');
    console.log('='.repeat(60));

    return successResponse(res, "Order created successfully", {
      success:           true,
      order_id:          finalOrderId,
      database_order_id: savedOrder._id,
      amount:            ccavenueParams.amount,
      currency,
      encrypted_data:    encryptedData,
      access_code:       accessCode,
      gateway_url:       gatewayUrl,
      merchant_id:       merchantId,
      qr_code:           savedOrder.payment_qr_code || null,
      qr_url:            savedOrder.payment_qr_url  || null,
      payment_page_url:  `${FRONTEND_BASE_URL}/payment/${finalOrderId}`,
      frontend_redirect_urls: {
        success: `${FRONTEND_BASE_URL}/payment/success`,
        failure: `${FRONTEND_BASE_URL}/payment/failed`,
        cancel:  `${FRONTEND_BASE_URL}/payment/cancelled`,
        error:   `${FRONTEND_BASE_URL}/payment/error`,
      },
    });

  } catch (err) {
    console.error('✗ Error in createPaymentOrder:', err);
    return errorResponse(res, "An unexpected error occurred");
  }
};

// ==================== ADMIN CREATE ORDER ====================

const adminCreateOrder = async (req, res) => {
  try {
    const {
      customer_name, customer_email, customer_phone,
      cart_items, delivery_address,
      delivery_charges = 0, branding_charges = 0, free_delivery = false,
      gst_no, subtotal, tax_amount, discount_amount, total_amount,
      payment_type = "Online Payment", notes, admin_id,
    } = req.body;

    console.log('='.repeat(60));
    console.log('Admin creating order:', { customer_email, admin_id });

    if (!customer_name || !customer_email || !customer_phone || !cart_items || !delivery_address) {
      return errorResponse(res, "Missing required fields");
    }

    // ── DEBUG block — remove after confirming user lookup works ──────────────
    try {
      const registeredModels = Object.keys(mongoose.models);
      console.log('[DEBUG] Registered Mongoose models:', registeredModels);
      if (mongoose.models.User) {
        console.log('[DEBUG] User model collection:', mongoose.models.User.collection.collectionName);
      } else {
        console.warn('[DEBUG] ⚠ "User" not in mongoose.models');
      }
      const rawUser = await mongoose.models.User?.findOne(
        { email: customer_email.toLowerCase().trim() },
        { _id: 1, email: 1 }
      ).lean();
      console.log('[DEBUG] Raw direct query result:', rawUser);
    } catch (debugErr) {
      console.error('[DEBUG] Error:', debugErr.message);
    }
    // ── END DEBUG ─────────────────────────────────────────────────────────────

    const userId = await findUserIdByEmail(customer_email);
    console.log(`User lookup → userId: ${userId}`);

    const credentialCheck = validateCCAvenueCredentials();
    if (!credentialCheck.valid) return errorResponse(res, credentialCheck.error);

    const { merchantId, workingKey, accessCode } = credentialCheck.credentials;
    const BACKEND_BASE_URL  = getEnv('BACKEND_BASE_URL',  'https://printe.in');
    const FRONTEND_BASE_URL = getEnv('FRONTEND_BASE_URL', 'http://localhost:5173');
    const gatewayUrl        = getGatewayUrl();
    const invoiceNo         = `PRINTE${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const processedCartItems = cart_items.map(item => ({
      product_id:   item.product_id   || '',
      product_name: item.product_name || '',
      quantity:     parseInt(item.quantity)               || 1,
      mrp_price:    parseFloat(item.mrp_price || item.MRP_price || 0),
      price:        parseFloat(item.price)                || 0,
      image:        item.image  || '',
      size:         item.size   || '',
      color:        item.color  || '',
      notes:        item.notes  || '',
      photo_frame_details: item.photo_frame_details || null,
      is_photobook: Boolean(item.is_photobook || item.photobook_design_id),
      photobook_design_id: item.photobook_design_id || item.photobook_details?.design_id || null,
      photobook_details: item.photobook_details || null,
      photobook_design_data: item.photobook_design_data || null,
      product_design_file: item.product_design_file || '',
      final_total: parseFloat(item.final_total || 0),
      final_total_withoutGst: parseFloat(item.final_total_withoutGst || 0),
      cgst: item.cgst || 0,
      sgst: item.sgst || 0,
    }));

    const processedAddress = {
      name:          customer_name,
      email:         customer_email,
      mobile_number: customer_phone,
      street: delivery_address.street
        || [delivery_address.address_line1, delivery_address.address_line2].filter(Boolean).join(', ')
        || '',
      landmark:     delivery_address.landmark     || delivery_address.address_line2 || '',
      city:         delivery_address.city         || '',
      state:        delivery_address.state        || '',
      pincode:      delivery_address.pincode      || '',
      country:      delivery_address.country      || 'India',
      address_type: delivery_address.address_type || 'home',
    };

    const ccavenueParams = {
      merchant_id:      merchantId,
      order_id:         invoiceNo,
      amount:           parseFloat(total_amount || 0).toFixed(2),
      currency:         "INR",
      redirect_url:     `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
      cancel_url:       `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
      language:         'EN',
      billing_name:     customer_name.substring(0, 50),
      billing_email:    customer_email,
      billing_tel:      customer_phone.substring(0, 20),
      billing_address:  (processedAddress.street || '').substring(0, 100),
      billing_city:     processedAddress.city    || '',
      billing_state:    processedAddress.state   || '',
      billing_zip:      processedAddress.pincode || '',
      billing_country:  processedAddress.country || 'India',
      delivery_name:    customer_name.substring(0, 50),
      delivery_address: (processedAddress.street || '').substring(0, 100),
      delivery_city:    processedAddress.city    || '',
      delivery_state:   processedAddress.state   || '',
      delivery_zip:     processedAddress.pincode || '',
      delivery_country: processedAddress.country || 'India',
      delivery_tel:     customer_phone.substring(0, 20),
      merchant_param1:  userId ? userId.toString() : '',
      merchant_param2:  '',
      merchant_param3:  'admin',
    };

    let encryptedData = new CCAvenue(workingKey).encryptData(ccavenueParams);

    let qrCodeData = null;
    try {
      qrCodeData = await generatePaymentQRCode({ invoice_no: invoiceNo }, encryptedData, accessCode);
    } catch (err) {
      console.log('⚠ QR generation skipped:', err.message);
    }

    const orderData = {
      user_id:             userId,
      cart_items:          processedCartItems,
      delivery_address:    processedAddress,
      order_status:        "pending payment",
      total_price:         parseFloat(total_amount    || 0),
      DeliveryCharges:     parseFloat(delivery_charges || 0),
      BrandingCharges:     parseFloat(branding_charges || 0),
      FreeDelivery:        !!free_delivery,
      payment_type,
      invoice_no:          invoiceNo,
      payment_status:      "pending",
      gst_no:              gst_no || "",
      subtotal:            parseFloat(subtotal         || 0),
      tax_amount:          parseFloat(tax_amount       || 0),
      discount_amount:     parseFloat(discount_amount  || 0),
      total_amount:        parseFloat(total_amount     || 0),
      payment_option:      "full",
      created_by:          "admin",
      admin_notes:         notes    || "",
      created_by_admin_id: admin_id || null,
    };

    if (qrCodeData) {
      orderData.payment_qr_code        = qrCodeData.qr_code;
      orderData.payment_qr_url         = qrCodeData.qr_url;
      orderData.qr_code_generated_at   = qrCodeData.generated_at;
      orderData.payment_encrypted_data = qrCodeData.encrypted_data;
      orderData.payment_access_code    = qrCodeData.access_code;
      orderData.payment_gateway_url    = gatewayUrl;
    }

    const savedOrder = await new OrderDetailsSchema(orderData).save();

    ccavenueParams.merchant_param2 = savedOrder._id.toString();
    encryptedData = new CCAvenue(workingKey).encryptData(ccavenueParams);
    await OrderDetailsSchema.findByIdAndUpdate(savedOrder._id, {
      payment_encrypted_data: encryptedData,
    });

    // ── ✅ Clear cart for this user (admin orders won't have a guestId) ────────
    if (userId) {
      await clearCartAfterOrder({ userId });
    }

    console.log(`✓ Admin order created: ${savedOrder.invoice_no} | user_id: ${userId}`);
    console.log('='.repeat(60));

    return successResponse(res, "Order created", {
      order_id:       savedOrder._id,
      invoice_no:     savedOrder.invoice_no,
      payment_status: savedOrder.payment_status,
      total_amount:   savedOrder.total_amount,
      payment_link:   `${FRONTEND_BASE_URL}/payment/${savedOrder.invoice_no}`,
      qr_code:        savedOrder.payment_qr_code || null,
      qr_url:         savedOrder.payment_qr_url  || null,
      user_id:        userId,
    });

  } catch (err) {
    console.error('✗ Admin order error:', err);
    return errorResponse(res, "Failed to create order");
  }
};

// ==================== QR REDIRECT TO GATEWAY ====================

const qrRedirectToGateway = async (req, res) => {
  try {
    const { invoice_no } = req.params;
    console.log('='.repeat(60));
    console.log('QR redirect:', { invoice_no, timestamp: new Date().toISOString() });

    const order             = await OrderDetailsSchema.findOne({ invoice_no });
    const FRONTEND_BASE_URL = getEnv('FRONTEND_BASE_URL', 'https://printe.in');

    if (!order) {
      return res.redirect(`${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent('Order not found')}&order_id=${invoice_no}`);
    }
    if (order.payment_status === 'completed') {
      return res.redirect(`${FRONTEND_BASE_URL}/payment/success?order_id=${invoice_no}&tracking_id=${order.transaction_id || ''}&already_paid=true`);
    }
    if (order.payment_status === 'cancelled') {
      return res.redirect(`${FRONTEND_BASE_URL}/payment/cancelled?order_id=${invoice_no}`);
    }

    const credentialCheck = validateCCAvenueCredentials();
    if (!credentialCheck.valid) {
      return res.redirect(`${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent('Gateway configuration error')}&order_id=${invoice_no}`);
    }

    const { merchantId, workingKey, accessCode } = credentialCheck.credentials;
    const BACKEND_BASE_URL = getEnv('BACKEND_BASE_URL', 'https://printe.in');
    const gatewayUrl       = getGatewayUrl();

    let encryptedData    = order.payment_encrypted_data;
    let storedAccessCode = order.payment_access_code;
    const needsRegen     = !encryptedData || !storedAccessCode || storedAccessCode !== accessCode;

    if (needsRegen) {
      console.log('⚠ Regenerating encrypted data for QR redirect');
      const ccavenueParams = {
        merchant_id:      merchantId,
        order_id:         order.invoice_no,
        amount:           order.total_amount.toFixed(2),
        currency:         "INR",
        redirect_url:     `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
        cancel_url:       `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
        language:         'EN',
        billing_name:     (order.delivery_address?.name           || 'Customer').substring(0, 50),
        billing_email:     order.delivery_address?.email          || 'noreply@example.com',
        billing_address:  (order.delivery_address?.street        || 'NA').substring(0, 100),
        billing_city:      order.delivery_address?.city           || 'NA',
        billing_state:     order.delivery_address?.state          || 'NA',
        billing_zip:       order.delivery_address?.pincode        || '000000',
        billing_country:   order.delivery_address?.country        || 'India',
        billing_tel:      (order.delivery_address?.mobile_number  || '0000000000').substring(0, 20),
        delivery_name:    (order.delivery_address?.name           || 'Customer').substring(0, 50),
        delivery_address: (order.delivery_address?.street         || 'NA').substring(0, 100),
        delivery_city:     order.delivery_address?.city           || 'NA',
        delivery_state:    order.delivery_address?.state          || 'NA',
        delivery_zip:      order.delivery_address?.pincode        || '000000',
        delivery_country:  order.delivery_address?.country        || 'India',
        delivery_tel:     (order.delivery_address?.mobile_number  || '0000000000').substring(0, 20),
        merchant_param1:   order.user_id?.toString()              || '',
        merchant_param2:   order._id.toString(),
        merchant_param3:  'qr_scan',
      };

      try {
        encryptedData    = new CCAvenue(workingKey).encryptData(ccavenueParams);
        storedAccessCode = accessCode;
        await OrderDetailsSchema.findByIdAndUpdate(order._id, {
          payment_encrypted_data: encryptedData,
          payment_access_code:    storedAccessCode,
          payment_gateway_url:    gatewayUrl,
        }).catch(e => console.warn('⚠ Could not persist re-encrypted data:', e.message));
      } catch (encryptError) {
        console.error('✗ Encryption failed:', encryptError);
        return res.redirect(`${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent('Encryption failed')}`);
      }
    } else {
      console.log('✓ Using stored encrypted data');
    }

    if (!encryptedData || !storedAccessCode) {
      return res.redirect(`${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent('Payment data incomplete')}`);
    }

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Redirecting to Payment Gateway...</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; justify-content: center; align-items: center; min-height: 100vh; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 20px; }
    .container { background: white; padding: 50px 40px; border-radius: 24px; box-shadow: 0 25px 70px rgba(0,0,0,0.4); max-width: 500px; width: 100%; text-align: center; animation: slideIn 0.6s ease-out; }
    @keyframes slideIn { from { opacity: 0; transform: translateY(30px); } to { opacity: 1; transform: translateY(0); } }
    .spinner { border: 5px solid #f3f3f3; border-top: 5px solid #667eea; border-radius: 50%; width: 70px; height: 70px; animation: spin 1s linear infinite; margin: 0 auto 30px; }
    @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    h2 { color: #2d3748; margin: 0 0 15px; font-size: 28px; font-weight: 800; }
    .subtitle { color: #718096; margin: 0 0 35px; font-size: 16px; }
    .order-info { background: linear-gradient(135deg, #f7fafc 0%, #edf2f7 100%); padding: 25px; border-radius: 16px; margin-top: 30px; border: 2px solid #e2e8f0; }
    .order-row { display: flex; justify-content: space-between; align-items: center; margin: 12px 0; padding: 10px 0; }
    .order-row:not(:last-child) { border-bottom: 1px solid #e2e8f0; }
    .label { color: #4a5568; font-weight: 600; font-size: 15px; }
    .value { color: #2d3748; font-weight: 700; font-size: 15px; }
    .amount { color: #667eea; font-size: 32px; font-weight: 900; }
    .security { display: flex; align-items: center; justify-content: center; margin-top: 30px; padding: 15px; background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border-radius: 12px; border: 2px solid #86efac; }
    .security-text { color: #166534; font-size: 14px; font-weight: 700; margin-left: 10px; }
    .progress { width: 100%; height: 5px; background: #e2e8f0; border-radius: 3px; overflow: hidden; margin-top: 25px; }
    .progress-fill { height: 100%; background: linear-gradient(90deg, #667eea, #764ba2); animation: progress 1.5s ease-in-out; }
    @keyframes progress { from { width: 0%; } to { width: 100%; } }
    .gateway { margin-top: 20px; padding-top: 20px; border-top: 2px solid #e2e8f0; }
    .gateway p { color: #718096; font-size: 13px; margin-bottom: 8px; }
    .badge { display: inline-block; background: #003366; color: white; padding: 8px 20px; border-radius: 8px; font-weight: 700; font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="spinner"></div>
    <h2>Redirecting to Payment</h2>
    <p class="subtitle">Connecting to CCAvenue payment gateway...</p>
    <div class="order-info">
      <div class="order-row"><span class="label">Order ID</span><span class="value">${order.invoice_no}</span></div>
      <div class="order-row"><span class="label">Amount</span><span class="amount">&#8377;${order.total_amount.toFixed(2)}</span></div>
      <div class="order-row"><span class="label">Customer</span><span class="value">${order.delivery_address?.name || 'Customer'}</span></div>
    </div>
    <div class="security">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#166534" stroke-width="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      <span class="security-text">&#128274; Secure Payment</span>
    </div>
    <div class="progress"><div class="progress-fill"></div></div>
    <div class="gateway"><p>Powered by</p><span class="badge">CCAvenue</span></div>
    <form id="paymentForm" method="post" action="${gatewayUrl}">
      <input type="hidden" name="encRequest"   value="${encryptedData}">
      <input type="hidden" name="access_code"  value="${storedAccessCode}">
    </form>
  </div>
  <script>
    setTimeout(() => { document.getElementById('paymentForm').submit(); }, 1500);
    setTimeout(() => {
      const btn = document.createElement('button');
      btn.textContent = 'Click here if not redirected';
      btn.style.cssText = 'margin-top:20px;padding:12px 24px;background:#667eea;color:white;border:none;border-radius:8px;font-weight:bold;cursor:pointer;';
      btn.onclick = () => document.getElementById('paymentForm').submit();
      document.querySelector('.container').appendChild(btn);
    }, 5000);
  </script>
</body>
</html>`;

    console.log('✓ Sending QR redirect page | Gateway:', gatewayUrl);
    console.log('='.repeat(60));
    return res.send(html);

  } catch (err) {
    console.error('✗ QR redirect error:', err);
    const FRONTEND_BASE_URL = getEnv('FRONTEND_BASE_URL', 'https://printe.in');
    return res.redirect(`${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent('Payment system error: ' + err.message)}`);
  }
};

// ==================== CALLBACK HANDLER ====================


const handleCCAvenueCallback = async (req, res) => {
  const FRONTEND_BASE_URL = getEnv(
    'FRONTEND_BASE_URL',
    'http://localhost:5173'
  ).replace(/\/+$/, '');

  try {
    console.log('='.repeat(60));
    console.log('[CCAvenue] Callback received:', {
      method: req.method,
      timestamp: new Date().toISOString(),
    });

    // --------------------------------------------------
    // 1. Get encrypted response
    // --------------------------------------------------

    const encResp = req.body?.encResp || req.query?.encResp;

    if (!encResp) {
      console.error('[CCAvenue] Missing encrypted response');

      return res.redirect(
        `${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent(
          'No response from payment gateway'
        )}`
      );
    }

    // --------------------------------------------------
    // 2. Validate CCAvenue credentials
    // --------------------------------------------------

    const credentialCheck = validateCCAvenueCredentials();

    if (!credentialCheck.valid) {
      console.error('[CCAvenue] Invalid gateway credentials');

      return res.redirect(
        `${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent(
          'Gateway configuration error'
        )}`
      );
    }

    // --------------------------------------------------
    // 3. Decrypt CCAvenue response
    // --------------------------------------------------

    let decryptedData;

    try {
      decryptedData = new CCAvenue(
        credentialCheck.credentials.workingKey
      ).decryptData(encResp);

      console.log('[CCAvenue] Response decrypted successfully');

    } catch (err) {
      console.error('[CCAvenue] Decryption error:', err);

      return res.redirect(
        `${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent(
          'Invalid response from payment gateway'
        )}`
      );
    }

    // --------------------------------------------------
    // 4. Extract payment details
    // --------------------------------------------------

    const {
      order_id,
      tracking_id,
      bank_ref_no,
      order_status,
      failure_message,
      status_message,
      amount,
      payment_mode,
      card_name,
    } = decryptedData;

    const invoiceNumber = String(order_id || '').trim();
    const paymentStatus = String(order_status || '')
      .trim()
      .toLowerCase();

    console.log('[CCAvenue] Payment details:', {
      order_id: invoiceNumber,
      tracking_id,
      order_status,
      amount,
      merchant_param2: decryptedData.merchant_param2,
    });

    if (!invoiceNumber) {
      console.error('[CCAvenue] Missing order_id');

      return res.redirect(
        `${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent(
          'Invalid payment response'
        )}`
      );
    }

    // --------------------------------------------------
    // 5. Find the corresponding MongoDB order
    // --------------------------------------------------

    let order = await OrderDetailsSchema.findOne({
      invoice_no: invoiceNumber,
    });

    // Fallback 1: Case-insensitive invoice number lookup
    if (!order) {
      const escapedInvoice = invoiceNumber.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
      );

      order = await OrderDetailsSchema.findOne({
        invoice_no: {
          $regex: `^${escapedInvoice}$`,
          $options: 'i',
        },
      });

      if (order) {
        console.log('[CCAvenue] Order found using case-insensitive lookup');
      }
    }

    // Fallback 2: MongoDB order ID from merchant_param2
    if (!order && decryptedData.merchant_param2) {
      try {
        const mongoOrderId = String(
          decryptedData.merchant_param2
        ).trim();

        order = await OrderDetailsSchema.findById(mongoOrderId);

        if (order) {
          console.log('[CCAvenue] Order found using merchant_param2');
        }

      } catch (err) {
        console.error(
          '[CCAvenue] Invalid merchant_param2:',
          err.message
        );
      }
    }

    // Stop processing if order is not found
    if (!order) {
      console.error('[CCAvenue] ORDER NOT FOUND:', {
        invoice_no: invoiceNumber,
        merchant_param2: decryptedData.merchant_param2,
        order_status,
      });

      return res.redirect(
        `${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent(
          'Unable to locate your order. Please contact support.'
        )}`
      );
    }

    console.log('[CCAvenue] Order found:', {
      mongoId: order._id,
      invoice_no: order.invoice_no,
      previous_payment_status: order.payment_status,
    });

    // --------------------------------------------------
    // 6. Prepare payment update
    // --------------------------------------------------

    const updateData = {
      payment_date: new Date(),
      payment_mode: payment_mode || 'Online',
      card_name: card_name || '',
    };

    let frontendUrl;
    const params = new URLSearchParams();

    params.append('order_id', invoiceNumber);

    if (tracking_id) {
      params.append('tracking_id', tracking_id);
    }

    if (amount !== undefined && amount !== null) {
      params.append('amount', String(amount));
    }

    // --------------------------------------------------
    // 7. Handle successful payment
    // --------------------------------------------------

    if (paymentStatus === 'success') {

      // Do not downgrade an already completed order
      const alreadyCompleted =
        String(order.payment_status || '').toLowerCase() === 'completed';

      updateData.payment_status = 'completed';

      updateData.order_status =
        alreadyCompleted
          ? order.order_status
          : 'accounting team';

      if (tracking_id) {
        updateData.transaction_id = tracking_id;
      }

      if (bank_ref_no) {
        updateData.payment_id = bank_ref_no;
      }

      frontendUrl = `${FRONTEND_BASE_URL}/payment/success`;

      console.log('[CCAvenue] Payment successful');

      // --------------------------------------------------
      // 8. Update MongoDB order
      // --------------------------------------------------

      const updatedOrder = await OrderDetailsSchema.findByIdAndUpdate(
        order._id,
        { $set: updateData },
        { new: true, runValidators: true }
      );

      if (!updatedOrder) {
        throw new Error(
          `Failed to update order: ${invoiceNumber}`
        );
      }

      console.log('[CCAvenue] Order updated successfully:', {
        invoice_no: updatedOrder.invoice_no,
        payment_status: updatedOrder.payment_status,
        order_status: updatedOrder.order_status,
      });

      // --------------------------------------------------
      // 9. Coupon and cart processing
      // --------------------------------------------------

      // Execute these only on the first successful callback
      if (!alreadyCompleted) {

        const couponCodeToMark =
          order?.coupon?.code ||
          order?.phone_stand_details?.coupon_code ||
          order?.giveaway_coupon ||
          (order?.cart_items || []).find(
            i => i.giveaway_coupon
          )?.giveaway_coupon ||
          (order?.cart_items || []).find(
            i => i.phone_stand_details?.coupon_code
          )?.phone_stand_details?.coupon_code;

        // Mark coupon as used
        if (couponCodeToMark) {
          try {
            const {
              markCouponAsUsedAtomic,
            } = require('./coupen.controller');

            await markCouponAsUsedAtomic(
              couponCodeToMark,
              order.user_id
            );

            console.log(
              `[CCAvenue] Coupon marked as used: ${couponCodeToMark}`
            );

          } catch (cErr) {
            console.error(
              '[CCAvenue] Coupon update error:',
              cErr.message
            );
          }
        }

        // Clear cart after successful payment
        try {
          await clearCartAfterOrder({
            userId: order.user_id,
            guestId: order.guest_id,
            cartItemIds: order.cart_item_ids || [],
            giveawayCoupon: couponCodeToMark,
          });

          console.log('[CCAvenue] Cart cleared successfully');

        } catch (cartErr) {
          console.error(
            '[CCAvenue] Cart clearing error:',
            cartErr.message
          );
        }

      } else {
        console.log(
          '[CCAvenue] Duplicate successful callback. Skipping coupon and cart processing.'
        );
      }

    }

    // --------------------------------------------------
    // 10. Handle cancelled payment
    // --------------------------------------------------

    else if (paymentStatus === 'aborted') {

      updateData.payment_status = 'cancelled';
      updateData.order_status = 'cancelled';
      updateData.payment_failure_reason = 'User cancelled';

      frontendUrl = `${FRONTEND_BASE_URL}/payment/cancelled`;

      console.log('[CCAvenue] Payment cancelled');

    }

    // --------------------------------------------------
    // 11. Handle failed payment
    // --------------------------------------------------

    else if (paymentStatus === 'failure') {

      updateData.payment_status = 'failed';
      updateData.order_status = 'payment failed';

      updateData.payment_failure_reason =
        failure_message ||
        status_message ||
        'Payment failed';

      frontendUrl = `${FRONTEND_BASE_URL}/payment/failed`;

      if (failure_message) {
        params.append('message', failure_message);
      }

      console.log('[CCAvenue] Payment failed:', {
        failure_message,
        status_message,
      });

    }

    // --------------------------------------------------
    // 12. Handle unknown payment status
    // --------------------------------------------------

    else {

      updateData.payment_status = 'failed';
      updateData.order_status = 'payment failed';

      updateData.payment_failure_reason =
        status_message || 'Unknown payment status';

      frontendUrl = `${FRONTEND_BASE_URL}/payment/error`;

      console.error(
        '[CCAvenue] Unknown payment status:',
        order_status
      );

    }

    // --------------------------------------------------
    // 13. Update cancelled / failed / unknown orders
    // --------------------------------------------------

    if (paymentStatus !== 'success') {

      // Never downgrade an already completed payment
      if (
        String(order.payment_status || '').toLowerCase() === 'completed'
      ) {
        console.warn(
          '[CCAvenue] Ignoring non-success callback for an already completed order:',
          invoiceNumber
        );

        frontendUrl = `${FRONTEND_BASE_URL}/payment/success`;

        params.delete('message');

      } else {

        const updatedOrder = await OrderDetailsSchema.findByIdAndUpdate(
          order._id,
          { $set: updateData },
          { new: true, runValidators: true }
        );

        if (!updatedOrder) {
          throw new Error(
            `Failed to update payment status for order: ${invoiceNumber}`
          );
        }

        console.log('[CCAvenue] Order payment status updated:', {
          invoice_no: updatedOrder.invoice_no,
          payment_status: updatedOrder.payment_status,
        });
      }
    }

    // --------------------------------------------------
    // 14. Redirect customer
    // --------------------------------------------------

    const redirectUrl = `${frontendUrl}?${params.toString()}`;

    console.log('[CCAvenue] Redirecting customer:', redirectUrl);
    console.log('='.repeat(60));

    return res.redirect(redirectUrl);

  } catch (err) {

    console.error('[CCAvenue] CALLBACK PROCESSING ERROR:', {
      message: err.message,
      stack: err.stack,
    });

    return res.redirect(
      `${FRONTEND_BASE_URL}/payment/error?message=${encodeURIComponent(
        'Payment processing error. Please contact support.'
      )}`
    );
  }
};


// ==================== OTHER ENDPOINTS ====================

const getPaymentStatus = async (req, res) => {
  try {
    const { order_id } = req.params;
    if (!order_id) return errorResponse(res, "Order ID required");

    let order = await OrderDetailsSchema.findOne({ invoice_no: order_id });
    if (!order) order = await OrderDetailsSchema.findById(order_id).catch(() => null);
    if (!order) return errorResponse(res, "Order not found");

    return successResponse(res, "Status retrieved", {
      order_id:       order.invoice_no,
      database_id:    order._id,
      payment_status: order.payment_status,
      order_status:   order.order_status,
      transaction_id: order.transaction_id,
      payment_id:     order.payment_id,
      amount:         order.total_amount,
      payment_date:   order.payment_date,
      payment_mode:   order.payment_mode,
      failure_reason: order.payment_failure_reason,
      qr_code:        order.payment_qr_code,
      qr_url:         order.payment_qr_url,
    });
  } catch (err) {
    return errorResponse(res, SOMETHING_WENT_WRONG);
  }
};

const getOrderByInvoice = async (req, res) => {
  try {
    const { invoice_no } = req.params;
    const order = await OrderDetailsSchema.findOne({ invoice_no });
    if (!order) return errorResponse(res, "Order not found");

    return successResponse(res, "Order retrieved", {
      order_id:         order._id,
      invoice_no:       order.invoice_no,
      customer_name:    order.delivery_address.name,
      customer_email:   order.delivery_address.email,
      customer_phone:   order.delivery_address.mobile_number,
      cart_items:       order.cart_items,
      delivery_address: order.delivery_address,
      subtotal:         order.subtotal,
      tax_amount:       order.tax_amount,
      delivery_charges: order.DeliveryCharges,
      branding_charges: order.BrandingCharges,
      discount_amount:  order.discount_amount,
      total_amount:     order.total_amount,
      payment_status:   order.payment_status,
      order_status:     order.order_status,
      gst_no:           order.gst_no,
      created_by:       order.created_by,
      qr_code:          order.payment_qr_code,
      qr_url:           order.payment_qr_url,
    });
  } catch (err) {
    return errorResponse(res, "Failed to retrieve order");
  }
};

const getQRCode = async (req, res) => {
  try {
    const { order_id } = req.params;
    const order = await OrderDetailsSchema.findOne({
      $or: [{ invoice_no: order_id }, { _id: order_id }],
    });
    if (!order)                 return errorResponse(res, "Order not found");
    if (!order.payment_qr_code) return errorResponse(res, "QR code not available");

    return successResponse(res, "QR Code retrieved", {
      order_id:       order.invoice_no,
      qr_code:        order.payment_qr_code,
      qr_url:         order.payment_qr_url,
      generated_at:   order.qr_code_generated_at,
      payment_status: order.payment_status,
      total_amount:   order.total_amount,
    });
  } catch (err) {
    return errorResponse(res, "Failed to retrieve QR code");
  }
};

const getAllOrders = async (req, res) => {
  try {
    const { page = 1, limit = 20, payment_status, order_status, created_by, search } = req.query;
    const query = {};

    if (payment_status) query.payment_status = payment_status;
    if (order_status)   query.order_status   = order_status;
    if (created_by)     query.created_by     = created_by;
    if (search) {
      query.$or = [
        { invoice_no:               { $regex: search, $options: 'i' } },
        { 'delivery_address.email': { $regex: search, $options: 'i' } },
        { 'delivery_address.name':  { $regex: search, $options: 'i' } },
      ];
    }

    const skip   = (parseInt(page) - 1) * parseInt(limit);
    const orders = await OrderDetailsSchema
      .find(query)
      .select('-payment_qr_code -payment_encrypted_data')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await OrderDetailsSchema.countDocuments(query);

    return successResponse(res, "Orders retrieved", {
      orders,
      pagination: {
        total,
        page:  parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (err) {
    return errorResponse(res, "Failed to retrieve orders");
  }
};

const generatePaymentLink = async (req, res) => {
  try {
    const { order_id } = req.params;
    const order = await OrderDetailsSchema.findOne({
      $or: [{ invoice_no: order_id }, { _id: order_id }],
    });
    if (!order) return errorResponse(res, "Order not found");
    if (order.payment_status !== 'pending') return errorResponse(res, "Link only for pending orders");

    const FRONTEND_BASE_URL = getEnv('FRONTEND_BASE_URL', 'https://printe.in');
    const BACKEND_BASE_URL  = getEnv('BACKEND_BASE_URL',  'https://printe.in');

    return successResponse(res, "Payment link generated", {
      payment_link:    `${FRONTEND_BASE_URL}/payment/${order.invoice_no}`,
      qr_payment_link: `${BACKEND_BASE_URL}/api/payment/qr-redirect/${order.invoice_no}`,
      order_id:        order.invoice_no,
      amount:          order.total_amount,
      customer_email:  order.delivery_address.email,
      qr_code:         order.payment_qr_code,
      qr_url:          order.payment_qr_url,
    });
  } catch (err) {
    return errorResponse(res, "Failed to generate link");
  }
};

const regenerateQRCode = async (req, res) => {
  try {
    const { order_id } = req.params;
    const order = await OrderDetailsSchema.findOne({
      $or: [{ invoice_no: order_id }, { _id: order_id }],
    });
    if (!order) return errorResponse(res, "Order not found");

    const credentialCheck = validateCCAvenueCredentials();
    if (!credentialCheck.valid) return errorResponse(res, credentialCheck.error);

    const { merchantId, workingKey, accessCode } = credentialCheck.credentials;
    const BACKEND_BASE_URL = getEnv('BACKEND_BASE_URL', 'https://printe.in');

    const ccavenueParams = {
      merchant_id:      merchantId,
      order_id:         order.invoice_no,
      amount:           order.total_amount.toFixed(2),
      currency:         "INR",
      redirect_url:     `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
      cancel_url:       `${BACKEND_BASE_URL}/api/payment/ccavenue/callback`,
      merchant_param2:  order._id.toString(),
    };

    const encryptedData = new CCAvenue(workingKey).encryptData(ccavenueParams);
    const qrCodeData    = await generatePaymentQRCode({ invoice_no: order.invoice_no }, encryptedData, accessCode);

    await OrderDetailsSchema.findByIdAndUpdate(order._id, {
      payment_qr_code:        qrCodeData.qr_code,
      payment_qr_url:         qrCodeData.qr_url,
      qr_code_generated_at:   qrCodeData.generated_at,
      payment_encrypted_data: qrCodeData.encrypted_data,
    });

    return successResponse(res, "QR Code regenerated", {
      order_id:     order.invoice_no,
      qr_code:      qrCodeData.qr_code,
      qr_url:       qrCodeData.qr_url,
      generated_at: qrCodeData.generated_at,
    });
  } catch (err) {
    return errorResponse(res, "Failed to regenerate QR");
  }
};

// ==================== EXPORTS ====================

module.exports = {
  createPaymentOrder,
  qrRedirectToGateway,
  handleCCAvenueCallback,
  getPaymentStatus,
  adminCreateOrder,
  getAllOrders,
  generatePaymentLink,
  getOrderByInvoice,
  regenerateQRCode,
  getQRCode,
  clearCartAfterOrder,
};