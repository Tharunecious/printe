const mongoose = require("mongoose");

// ==========================================
// Option Schema
// ==========================================
const optionSchema = new mongoose.Schema(
  {
    value: { type: String },
    _id: { type: String },
    variant_type: { type: String },
    image_names: { type: Array },
  },
  { _id: false }
);

// ==========================================
// Variant Schema
// ==========================================
const variantSchema = new mongoose.Schema(
  {
    variant_name: { type: String },
    variant_type: { type: String },
    options: [optionSchema],
    _id: { type: Number },
  },
  { _id: false }
);

// ==========================================
// Stock Information Schema
// ==========================================
const stockInfoSchema = new mongoose.Schema(
  {
    date: {
      type: Date,
      default: Date.now,
    },
    add_stock: {
      type: Number,
    },
    buy_price: { type: String },
    invoice: { type: String },
    handler_name: { type: String },
    location: { type: String },
    stock_images: { type: Array },
    notes: { type: String },
  },
  { _id: false }
);

// ==========================================
// Offline Stock Schema
// ==========================================
const stockOfflineSchema = new mongoose.Schema(
  {
    date: {
      type: Date,
      default: Date.now,
    },
    stock: {
      type: Number,
    },
    customer_details: { type: String },
    handler_name: { type: String },
    location: { type: String },
    notes: { type: String },
  },
  { _id: false }
);

// ==========================================
// Photobook Configuration Schema
// ==========================================
const photobookConfigSchema = new mongoose.Schema(
  {
    min_pages: {
      type: Number,
      default: 10,
    },
    max_pages: {
      type: Number,
      default: 60,
    },
    default_pages: {
      type: Number,
      default: 20,
    },
    page_increment: {
      type: Number,
      default: 2,
    },
    price_per_extra_page: {
      type: Number,
      default: 0,
    },
    is_giveaway: {
      type: Boolean,
      default: false,
    },
    supported_sizes: {
      type: [String],
      default: ["8x8", "10x10", "12x12"],
    },
    eligible_template_ids: {
      type: [String],
      default: [],
    },
    sizes: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    templates: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    variants: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    editions: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
  },
  { _id: false, strict: false }
);

// ==========================================
// Main Product Schema
// ==========================================
const productSchema = new mongoose.Schema(
  {
    sub_product_category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "sub product",
    },
    category_details: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "main category",
    },
    sub_category_details: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "sub category",
    },

    product_card_color: {
      type: String,
    },

    type: {
      type: String,
      enum: ["Stand Alone Product", "Variable Product"],
    },

    product_type: {
      type: String,
      default: "own Product",
    },

    HSNcode_time: { type: String },
    product_codeS_NO: { type: String },
    Vendor_Code: { type: String },

    product_Lock: { type: Boolean },
    is_acrylic: { type: Boolean },

    Production_time: { type: String },
    Stock_Arrangement_time: { type: String },

    GST: { type: String },
    Tax_prefernce: { type: String },

    is_visible: { type: Boolean },
    is_soldout: { type: Boolean },
    is_photoframe: { type: Boolean },

    is_customer: { type: Boolean },
    is_BNI: { type: Boolean },
    is_dealer: { type: Boolean },
    is_corporate: { type: Boolean },

    is_qr: { type: Boolean },
    is_limited: { type: Boolean },

    // Branding customization
    is_branding: {
      type: Boolean,
      default: false,
    },

    // Photobook product
    is_photobook: {
      type: Boolean,
      default: false,
    },

    photobook_config: {
      type: photobookConfigSchema,
      default: () => ({
        min_pages: 10,
        max_pages: 60,
        default_pages: 20,
        supported_sizes: ["8x8", "10x10", "12x12"],
        eligible_template_ids: [],
      }),
    },

    // Customization fields
    is_customization_enabled: {
      type: Boolean,
      default: false,
    },
    is_customization_mandatory: {
      type: Boolean,
      default: false,
    },
    is_proceed_with_design: {
      type: Boolean,
      default: true,
    },
    is_coupon_enabled: {
      type: Boolean,
      default: false,
    },
    customization_name_price: {
      type: Number,
      default: 10,
    },

    unit: { type: String },
    name: { type: String, required: true },
    Point_one: { type: String, required: true },
    Point_two: { type: String, required: true },
    Point_three: { type: String, required: true },
    Point_four: { type: String, required: true },

    stocks_status: {
      type: String,
      required: true,
    },
    stock_count: { type: Number },
    dropdown_gap: { type: Number },

    product_code: {
      type: String,
      required: true,
    },
    product_description_tittle: {
      type: String,
      required: true,
    },

    images: { type: Array },

    seo_title: { type: String },
    quantity_type: { type: String },
    max_quantity: { type: Number },
    seo_url: { type: String },
    seo_description: { type: String },
    seo_keywords: { type: Array },
    seo_img: { type: String },

    variants: [variantSchema],
    variants_price: { type: Array },
    description_tabs: { type: Array },
    quantity_discount_splitup: { type: Array },

    vendor_details: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "vendor",
    },
    vendor_product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "vendor",
    },

    new_product: {
      type: Boolean,
      default: false,
    },
    recommended_product: {
      type: Boolean,
      default: false,
    },
    popular_product: {
      type: Boolean,
      default: false,
    },

    MRP_price: {
      type: String,
      required: true,
    },
    offer_MRP_price: {
      type: String,
      default: "",
    },
    customer_product_price: {
      type: String,
      required: true,
    },
    Deler_product_price: {
      type: String,
      required: true,
    },
    corporate_product_price: {
      type: String,
      required: true,
    },

    parent_product_id: {
      type: String,
    },

    stock_info: [stockInfoSchema],
    stock_offline: [stockOfflineSchema],

    is_cloned: {
      type: Boolean,
      default: false,
    },
  },
  {
    collection: "product",
    timestamps: true,
  }
);

// ==========================================
// Export Product Model
// ==========================================
module.exports = mongoose.model("product", productSchema);
