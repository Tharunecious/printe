import { useState, useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { IconHelper } from "../../helper/IconHelper";
import _ from "lodash";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { BsArrowRight } from "react-icons/bs";

// Safe icon component with fallback
const SafeIcon = ({ icon: IconComponent, className, fallback = "→", ...props }) => {
  if (!IconComponent || typeof IconComponent !== 'function') {
    return <span className={className}>{fallback}</span>;
  }
  return <IconComponent className={className} {...props} />;
};

// Shimmering gradient component for "Coming Soon"
const ComingSoonBadge = () => (
  <div className="relative inline-block">
    <span className="bg-gradient-to-r from-yellow-400 via-yellow-500 to-yellow-400 bg-size-200 bg-pos-0 px-3 py-1 rounded-full text-white font-medium text-xs animate-shimmer">
      Coming Soon
    </span>
  </div>
);

const NavMenu = () => {
  const { menu } = useSelector((state) => state.publicSlice);
  const navigation = useNavigate();
  const dropdownRefs = useRef({});


  const [isExploreHovered, setIsExploreHovered] = useState(false);

  // State management
  const [activeDropdown, setActiveDropdown] = useState({
    megaMenu: false,
    categories: {},
  });

  const [isAnyMegaMenuOpen, setIsAnyMegaMenuOpen] = useState(false);
  const [hoverStates, setHoverStates] = useState({
    category_id: null,
    side_category_id: null,
    sideSubcatId: null,
  });

  // Helper function to check if subcategory has visible products
  const hasVisibleProducts = (category, subcatId) => {
    if (!category.product_details || !Array.isArray(category.product_details)) {
      return false;
    }

    return category.product_details.some(
      (product) =>
        product.sub_category_details === subcatId &&
        product.is_visible === true
    );
  };

  // Helper function to get visible subcategories
  const getVisibleSubcategories = (category) => {
    if (!category.sub_categories_details || !Array.isArray(category.sub_categories_details)) {
      return [];
    }

    return category.sub_categories_details.filter(subcat =>
      hasVisibleProducts(category, subcat._id)
    );
  };

  // Helper function to get all subcategories (visible + non-visible) sorted by position
  const getAllSubcategories = (category) => {
    if (!category.sub_categories_details || !Array.isArray(category.sub_categories_details)) {
      return [];
    }
    // Sort by position
    return [...category.sub_categories_details].sort((a, b) => (a.position || 0) - (b.position || 0));
  };

  // Helper function to check if category has any visible products
  const hasAnyVisibleProducts = (category) => {
    if (!category.product_details || !Array.isArray(category.product_details)) {
      return false;
    }
    return category.product_details.some(product => product.is_visible === true);
  };

  // Helper function to get total visible products count in category
  const getVisibleProductsCount = (category) => {
    if (!category.product_details || !Array.isArray(category.product_details)) {
      return 0;
    }
    return category.product_details.filter(product => product.is_visible === true).length;
  };

  // Helper function to get nav menu image based on type and main category
  const getNavMenuImage = (mainCategory, placeholderType) => {
    // placeholderType: 'square' or 'horizontal'

    // Get image from main category
    if (mainCategory) {
      if (placeholderType === 'square' && mainCategory.nav_menu_square_image) {
        return mainCategory.nav_menu_square_image;
      } else if (placeholderType === 'horizontal' && mainCategory.nav_menu_horizontal_image) {
        return mainCategory.nav_menu_horizontal_image;
      }
    }

    // Fallback to default images
    const fallbackImages = {
      square: "https://printe.s3.ap-south-1.amazonaws.com/1765363921070-v9jypfz72rr.png",
      horizontal: "https://printe.s3.ap-south-1.amazonaws.com/1762926357351-sd9qoh5lhfh.jpg"
    };

    return fallbackImages[placeholderType] || fallbackImages.square;
  };

  // Close all dropdowns
  const closeAllDropdowns = () => {
    setActiveDropdown({
      megaMenu: false,
      categories: {},
    });
    setHoverStates({
      category_id: null,
      side_category_id: null,
      sideSubcatId: null,
    });
    setIsAnyMegaMenuOpen(false);
  };

  // Toggle dropdowns
  const toggleDropdown = (dropdownName, categoryId = null) => {
    if (dropdownName === "megaMenu") {
      setActiveDropdown((prev) => ({
        ...prev,
        megaMenu: !prev.megaMenu,
        categories: {},
      }));
      setIsAnyMegaMenuOpen(!activeDropdown.megaMenu);
    } else {
      setActiveDropdown((prev) => ({
        ...prev,
        megaMenu: false,
        categories: {
          [categoryId]: !prev.categories[categoryId],
        },
      }));
      setIsAnyMegaMenuOpen(!activeDropdown.categories[categoryId]);
    }
  };

  // Handle hover states
  const handleHoverState = (key, value) => {
    setHoverStates((prev) => ({ ...prev, [key]: value }));
  };

  // Click outside handler
  useEffect(() => {
    const handleClickOutside = (event) => {
      const shouldClose = !Object.values(dropdownRefs.current).some((ref) =>
        ref?.current?.contains(event.target)
      );

      if (shouldClose) closeAllDropdowns();
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filterMenu = menu.filter((menu) => menu.category_active_status == true)


  return (
    <div className="hidden lg:block xl:block 2xl:block bg-white h-full capitalize text-base px-2 sm-px-4 md:px-8 lg:px-10 w-full p-4">
      <div className="flex gap-x-3 xl:gap-x-10 h-full justify-center items-center w-full relative">
        {/* All Categories Mega Menu */}
        <div className="w-fit center_div rounded-md text-white">
          <div ref={(el) => (dropdownRefs.current.megaMenu = { current: el })}>
            <Link
              to={"/all-categories"}
              className="group inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-[#f2c41a] text-[#111827] hover:text-[#111827] font-bold text-sm shadow-md hover:shadow-lg transform  hover:text-[14.5px] active:translate-y-0 transition-all duration-200"
              onMouseEnter={() => setIsExploreHovered(true)}
              onMouseLeave={() => setIsExploreHovered(false)}
            >
              <span>All Categories</span>
              <motion.span
                animate={isExploreHovered
                  ? { x: [0, 6, 0] }
                  : { x: 0 }
                }
                transition={isExploreHovered
                  ? { duration: 0.55, repeat: Infinity, ease: "easeInOut" }
                  : { duration: 0.2 }
                }
                className="flex items-center"
              >
                <BsArrowRight className="text-base stroke-[0.5]" />
              </motion.span>
            </Link>

            {/* Mega Menu Content */}
            {activeDropdown.megaMenu && (
              <div
                className="absolute animate-fade-in w-[70vw] max-w-7xl z-50 top-16 left-0 transform rounded-xl  border border-gray-200 shadow-2xl "
                onMouseLeave={closeAllDropdowns}
              >
                <div className="p-8">
                  <div className="grid grid-cols-4 gap-8">
                    {/* Main Categories Column */}
                    <div className="col-span-1 border-r border-gray-200 pr-6">
                      <h3 className="font-bold text-gray-800 text-lg mb-6 pb-3 border-b border-gray-200">
                        All Categories
                      </h3>
                      <div className="space-y-2">
                        {filterMenu.map((category) => (
                          <div
                            key={category._id}
                            onMouseEnter={() =>
                              handleHoverState("side_category_id", category._id)
                            }
                            className={`p-3 rounded-lg cursor-pointer transition-all duration-200 ${hoverStates.side_category_id === category._id
                              ? "bg-blue-50 border border-blue-200"
                              : "hover:bg-gray-50"
                              }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-gray-800 text-sm">
                                {category.main_category_name}
                              </span>
                              <SafeIcon
                                icon={IconHelper.RIGHT_ARROW_ICON}
                                className={`text-xs ${hoverStates.side_category_id === category._id
                                  ? "text-blue-500"
                                  : "text-gray-400"
                                  }`}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Subcategories Column - Show when a category is hovered */}
                    <div className="col-span-3 overflow-y-scroll">
                      {hoverStates.side_category_id ? (
                        (() => {
                          const selectedCategory = menu.find(
                            (cat) => cat._id === hoverStates.side_category_id
                          );
                          const allSubcategories = getAllSubcategories(selectedCategory);
                          const hasAnyProducts = hasAnyVisibleProducts(selectedCategory);

                          if (!selectedCategory) return null;

                          // Calculate how many placeholder columns we need
                          const totalItems = allSubcategories.length;
                          const remainder = totalItems % 3;
                          const placeholdersNeeded = remainder > 0 ? 3 - remainder : 0;

                          return (
                            <div className="animate-fade-in">
                              <div className="flex items-center justify-between mb-6 pb-3 border-b border-gray-200">
                                <h3 className="font-bold text-gray-800 text-lg">
                                  {selectedCategory.main_category_name}
                                </h3>
                                {hasAnyProducts && (
                                  <span className="text-sm text-gray-500 bg-gray-100 px-3 py-1 rounded-full">
                                    {getVisibleProductsCount(selectedCategory)} products available
                                  </span>
                                )}
                              </div>

                              {allSubcategories.length > 0 ? (
                                <div className="grid grid-cols-2 lg:grid-cols-3 gap-6">
                                  {allSubcategories.map((subcat) => {
                                    const hasProducts = hasVisibleProducts(selectedCategory, subcat._id);

                                    return (
                                      <div
                                        key={subcat._id}
                                        onMouseEnter={() =>
                                          handleHoverState("sideSubcatId", subcat._id)
                                        }
                                        className={`p-4 rounded-lg border transition-all duration-200 cursor-pointer ${hoverStates.sideSubcatId === subcat._id
                                          ? hasProducts
                                            ? "border-yellow-300 bg-yellow-50 shadow-md"
                                            : "border-gray-300 bg-gray-50 shadow-md"
                                          : "border-gray-200 hover:border-gray-300 hover:shadow-sm"
                                          } ${!hasProducts ? 'opacity-80' : ''}`}
                                      >
                                        {/* Subcategory Image and Name */}
                                        <div className="flex items-center gap-4 mb-3">
                                          <div>
                                            <div className="flex flex-col items-center gap-2">
                                              <h4 className="font-semibold text-gray-800 text-sm">
                                                {subcat.sub_category_name}
                                              </h4>
                                              {!hasProducts && <ComingSoonBadge />}
                                            </div>
                                            <p className="text-xs text-gray-500 mt-1">
                                              {hasProducts
                                                ? `${selectedCategory.product_details?.filter(
                                                  p => p.sub_category_details === subcat._id && p.is_visible
                                                ).length || 0} products`
                                                : ''
                                              }
                                            </p>
                                          </div>
                                        </div>

                                        {/* Products Preview - Only show if has visible products */}
                                        {hasProducts ? (
                                          <div className="space-y-2">
                                            {selectedCategory.product_details
                                              ?.filter(
                                                p => p.sub_category_details === subcat._id && p.is_visible
                                              )
                                              .slice(0, 3)
                                              .map((product) => (
                                                <div
                                                  key={product._id}
                                                  className="flex items-center gap-3 p-2 rounded-md hover:bg-white transition-colors group"
                                                  onClick={() => {
                                                    navigation(`/product/${product.seo_url}`);
                                                    closeAllDropdowns();
                                                  }}
                                                >
                                                  <div className="w-8 h-8 rounded border border-gray-200  flex-shrink-0">
                                                    <img fetchpriority="high" loading="eager"
                                                      src={_.get(product, "variants[0].options[0].image_names[0].url") || _.get(
                                                        product,
                                                        "images[0].path",
                                                        "/placeholder-product.jpg"
                                                      )}
                                                      alt={product.name}
                                                      className="w-full h-full object-cover"
                                                      onError={(e) => {
                                                        e.target.src = "/placeholder-product.jpg";
                                                      }}
                                                    />
                                                  </div>
                                                  <span className="text-xs text-gray-700 truncate group-hover:text-yellow-600 transition-colors">
                                                    {product.name}
                                                  </span>
                                                </div>
                                              ))}
                                          </div>
                                        ) : (
                                          <div className="text-center py-4">
                                            <p className="text-gray-400 text-sm italic">
                                              Guess what's coming? Stay tuned!
                                            </p>
                                          </div>
                                        )}

                                        {/* View All Products Link - Only show if has visible products and more than 3 products */}
                                        {hasProducts && selectedCategory.product_details?.filter(
                                          p => p.sub_category_details === subcat._id && p.is_visible
                                        ).length > 3 && (
                                            <div className="mt-3 pt-2 border-t border-gray-100">
                                              <div
                                                className="text-xs text-black  font-medium cursor-pointer flex items-center gap-1"
                                                onClick={() => {
                                                  navigation(
                                                    `/category/${selectedCategory.slug}/${subcat.slug}`
                                                  );
                                                  closeAllDropdowns();
                                                }}
                                              >
                                                View all products
                                                <SafeIcon icon={IconHelper.RIGHT_ARROW_ICON} className="text-xs" />
                                              </div>
                                            </div>
                                          )}
                                      </div>
                                    );
                                  })}

                                  {/* Add image placeholders for remaining columns - Use nav menu images from main category */}
                                  {/* {(() => {
                                    const totalItems = allSubcategories.length;
                                    const remainder = totalItems % 3;
                                    const placeholdersNeeded = remainder > 0 ? 3 - remainder : 0;

                                    if (placeholdersNeeded === 2) {
                                      const imageToUse = getNavMenuImage(selectedCategory, 'horizontal');
                                      return (
                                        <div
                                          key="placeholder-horizontal"
                                          className="col-span-2 p-4 rounded-lg border border-gray-200 bg-gray-50 hidden lg:flex lg:items-center lg:justify-center"
                                        >
                                          <img   fetchpriority="high" loading="eager"
                                            src={imageToUse}
                                            alt={`${selectedCategory.main_category_name} Banner`}
                                            className="w-full h-64 object-cover rounded-lg border border-gray-300"
                                            onError={(e) => {
                                              e.target.src = "/placeholder-category.jpg";
                                            }}
                                          />
                                        </div>
                                      );
                                    }

                                    if (placeholdersNeeded === 1) {
                                      const imageToUse = getNavMenuImage(selectedCategory, 'square');
                                      return (
                                        <div
                                          key="placeholder-square"
                                          className="p-4 rounded-lg border border-gray-200 bg-gray-50 hidden lg:flex lg:items-center lg:justify-center"
                                        >
                                          <img   fetchpriority="high" loading="eager"
                                            src={imageToUse}
                                            alt={`${selectedCategory.main_category_name} Image`}
                                            className="w-full h-64 object-cover rounded-lg border border-gray-300"
                                            onError={(e) => {
                                              e.target.src = "/placeholder-category.jpg";
                                            }}
                                          />
                                        </div>
                                      );
                                    }

                                    return null;
                                  })()} */}
                                </div>
                              ) : (
                                <div className="text-center py-12">
                                  <p className="text-gray-500 text-2xl">No subcategories available</p>
                                </div>
                              )}

                              {/* View All Category Button - Only show if category has visible products */}
                              {hasAnyProducts && (
                                <div className="mt-8 pt-6 border-t border-gray-200">
                                  <button
                                    onClick={() => {
                                      navigation(`/category/${selectedCategory.slug}`);
                                      closeAllDropdowns();
                                    }}
                                    className="px-8 py-3 bg-gradient-to-r from-yellow-400 to-yellow-700 text-black rounded-xl  transition-all duration-300 shadow-lg hover:shadow-xl font-semibold flex items-center gap-3 mx-auto transform hover:scale-105"
                                  >
                                    <span>Explore All {selectedCategory.main_category_name}</span>
                                    <SafeIcon icon={IconHelper.RIGHT_ARROW_ICON} className="text-sm transform group-hover:translate-x-1 transition-transform" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        // Default view when no category is hovered
                        <div className="flex flex-col items-center justify-center h-full py-16">
                          <div className="w-24 h-24 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                            <div className="text-3xl text-gray-400">📁</div>
                          </div>
                          <h3 className="text-lg font-semibold text-gray-700 mb-2">
                            Browse Categories
                          </h3>
                          <p className="text-gray-500 text-center max-w-md">
                            Hover over a category on the left to see available subcategories and products
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Individual Category Dropdowns */}
        {menu
          .filter((cat) => cat.Add_to_nav || cat.category_active_status)
          .map((category) => {
            const visibleSubCategories = getVisibleSubcategories(category);
            const allSubCategories = getAllSubcategories(category);
            const totalProducts = _.get(category, "product_details", []);
            const hasAnyProducts = hasAnyVisibleProducts(category);
            const categorySlug =
              category.slug ||
              String(category.main_category_name || "").trim().replace(/\s+/g, "-");

            const showAsMegaMenu =
              allSubCategories.length > 2 || totalProducts > 10;

            if (allSubCategories.length === 0) {
              return (
                <div key={category._id} className="text-[16px] items-center">
                  <div className="text-black center_div gap-x-2 text-nowrap cursor-pointer py-2 px-4 rounded-lg transition-all duration-300">
                    <Link
                      to={`/category/${categorySlug}`}
                      className="center_div gap-x-2 font-bold"
                    >
                      {category.main_category_name}
                    </Link>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={category._id}
                className={`text-[16px] items-center ${showAsMegaMenu ? "" : "relative"
                  }`}
                ref={(el) =>
                (dropdownRefs.current[`category-${category._id}`] = {
                  current: el,
                })
                }
              >
                <div
                  className="text-black center_div gap-x-2 text-nowrap cursor-pointer py-2 px-4 rounded-lg transition-all duration-300"
                  onMouseEnter={() => {
                    toggleDropdown("categories", category._id);
                    handleHoverState("category_id", category._id);
                  }}
                >
                  <Link
                    to={`/category/${categorySlug}`}
                    className="center_div gap-x-2 font-bold"
                  >
                    {category.main_category_name}{" "}
                    {activeDropdown.categories[category._id] ? (
                      <IconHelper.UPARROW_ICON />
                    ) : (
                      <IconHelper.DOWNARROW_ICON />
                    )}
                  </Link>
                </div>

                {showAsMegaMenu ? (
                  // Mega Menu Version - Centered
                  activeDropdown.categories[category._id] && (
                    <div
                      className="absolute border border-gray-200 bg-white shadow-lg w-[75vw] max-h-[600px] overflow-auto left-1/2 -translate-x-1/2 z-50 p-8 top-[55px] rounded-xl"
                      onMouseLeave={closeAllDropdowns}
                    >
                      <div className="max-w-full mx-auto">
                        <div className="flex items-center justify-between mb-6">
                          <h2 className="text-xl font-bold text-gray-800">
                            {category.main_category_name}
                          </h2>
                          {hasAnyProducts && (
                            <span className="text-sm text-gray-500 bg-gray-100 px-3 py-1 rounded-full">
                              {getVisibleProductsCount(category)} products available
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                          {allSubCategories.map((subcat) => {
                            const hasProducts = hasVisibleProducts(category, subcat._id);

                            return (
                              <div
                                key={subcat._id}
                                className={`group transition-all duration-300 rounded-lg p-4 border ${hasProducts
                                  ? 'bg-white hover:bg-gray-50 border-transparent hover:border-gray-200'
                                  : 'bg-gray-50 border-gray-200 opacity-80'
                                  }`}
                              >
                                {/* Subcategory Title */}
                                <div
                                  onClick={() => {
                                    if (hasProducts) {
                                      navigation(
                                        `/category/${category.slug}/${subcat.slug}`
                                      );
                                      closeAllDropdowns();
                                    }
                                  }}
                                  className={`relative pb-2 mb-3 ${hasProducts ? 'cursor-pointer' : 'cursor-default'}`}
                                >
                                  <div className="flex items-center justify-between">
                                    <h3 className={`text-lg font-bold flex flex-col items-center gap-2 ${hasProducts
                                      ? 'text-gray-800 group-hover:text-yellow-600 transition-colors'
                                      : 'text-gray-500'
                                      }`}>
                                      {subcat.sub_category_name}
                                      {!hasProducts && <ComingSoonBadge />}
                                    </h3>
                                    {hasProducts && (
                                      <IconHelper.RIGHT_ARROW_ICON className="text-gray-400 text-sm group-hover:text-yellow-500" />
                                    )}
                                  </div>
                                  {hasProducts && (
                                    <div className="absolute bottom-0 left-0 w-0 h-0.5 bg-yellow-500 transition-all duration-300 group-hover:w-full"></div>
                                  )}
                                </div>

                                {/* Product List - Only show if has visible products */}
                                {hasProducts ? (
                                  <div className="flex flex-col gap-3">
                                    {category.product_details
                                      ?.filter(
                                        (p) => p.sub_category_details === subcat._id && p.is_visible === true
                                      )
                                      .slice(0, 5)
                                      .map((product, index) => (
                                        <Link
                                          to={`/product/${product.seo_url}`}
                                          key={product._id}
                                          className="flex items-center gap-3 p-2 rounded-md hover:bg-gray-100 transition-all duration-200 hover:translate-x-1 group/product"
                                          onClick={closeAllDropdowns}
                                          style={{
                                            transitionDelay: `${index * 50}ms`,
                                          }}
                                        >
                                          <div className="flex-shrink-0 w-10 h-10 rounded-lg overflow-hidden border border-gray-200 group-hover/product:border-yellow-300 transition-all">
                                            <img fetchpriority="high" loading="eager"
                                              src={_.get(product, "variants[0].options[0].image_names[0].url") || _.get(
                                                product,
                                                "images[0].path",
                                                "/placeholder-product.jpg"
                                              )}
                                              alt={product.name}
                                              className="w-full h-full object-cover hover:scale-105 transition-transform"
                                              onError={(e) => {
                                                e.target.src =
                                                  "/placeholder-product.jpg";
                                              }}
                                            />
                                          </div>
                                          <p className="text-sm font-medium text-gray-700 truncate group-hover/product:text-yellow-600 transition-colors">
                                            {product.name}
                                          </p>
                                          <IconHelper.RIGHT_ARROW_ICON className="text-gray-400 text-sm opacity-0 group-hover/product:opacity-100 transition-opacity ml-auto" />
                                        </Link>
                                      ))}
                                  </div>
                                ) : (
                                  <div className="text-center py-4">
                                    <p className="text-gray-400 text-sm italic">
                                      Guess what's coming? Stay tuned!
                                    </p>
                                  </div>
                                )}
                                {hasAnyProducts && (
                                  <div className="mt-2 text-center pt-4 border-t border-gray-200">
                                    <Link
                                      to={`/category/${category.slug}/${subcat.slug}`}
                                      className="inline-flex items-center gap-2 px-6 py-2 bg-gradient-to-r from-yellow-200 to-yellow-500 text-black hover:!text-black rounded-lg  transition-all duration-300 shadow-md hover:shadow-lg font-medium transform hover:scale-105"
                                      onClick={closeAllDropdowns}
                                    >
                                      View All {subcat.sub_category_name}
                                      <IconHelper.RIGHT_ARROW_ICON className="text-sm" />
                                    </Link>
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Add placeholder images for remaining grid columns - Use nav menu images from main category */}
                          {(() => {
                            const totalItems = allSubCategories.length;
                            const remainder = totalItems % 4;
                            const placeholdersNeeded = remainder > 0 ? 4 - remainder : 0;

                            // If 2 or more empty columns, show horizontal image spanning all empty columns
                            if (placeholdersNeeded >= 2) {
                              const imageToUse = getNavMenuImage(category, 'horizontal');
                              return (
                                <div
                                  key="placeholder-horizontal"
                                  className={`p-4 rounded-lg border border-gray-200 bg-gray-50 hidden lg:flex lg:items-center lg:justify-center ${placeholdersNeeded === 2 ? 'col-span-2' :
                                    placeholdersNeeded === 3 ? 'col-span-3' :
                                      'col-span-4'
                                    }`}
                                >
                                  <img fetchpriority="high" loading="eager"
                                    src={imageToUse}
                                    alt={`${category.main_category_name} Banner`}
                                    className="w-full h-full object-contain rounded-lg border border-gray-300"
                                    onError={(e) => {
                                      e.target.src = "/placeholder-category.jpg";
                                    }}
                                  />
                                </div>
                              );
                            }

                            // If only 1 empty column, show square image
                            if (placeholdersNeeded === 1) {
                              const imageToUse = getNavMenuImage(category, 'square');
                              return (
                                <div
                                  key="placeholder-square"
                                  className="p-4 rounded-lg border border-gray-200 bg-gray-50 hidden lg:flex lg:items-center lg:justify-center"
                                >
                                  <img fetchpriority="high" loading="eager"
                                    src={imageToUse}
                                    alt={`${category.main_category_name} Image`}
                                    className="w-full h-full object-cover rounded-lg border border-gray-300"
                                    onError={(e) => {
                                      e.target.src = "/placeholder-category.jpg";
                                    }}
                                  />
                                </div>
                              );
                            }

                            return null;
                          })()}
                        </div>
                      </div>
                    </div>
                  )
                ) : (
                  // Compact Dropdown Version
                  activeDropdown.categories[category._id] && (
                    <div
                      className="absolute border border-gray-200 bg-white shadow-lg min-w-[250px] z-50 py-3 top-[55px] right-0 rounded-xl overflow-hidden"
                      onMouseLeave={closeAllDropdowns}
                    >
                      {allSubCategories.map((subcat) => {
                        const hasProducts = hasVisibleProducts(category, subcat._id);

                        return (
                          <div key={subcat._id} className="group">
                            <div
                              onClick={() => {
                                if (hasProducts) {
                                  navigation(
                                    `/category/${category.slug}/${subcat.slug}`
                                  );
                                  closeAllDropdowns();
                                }
                              }}
                              className={`px-4 py-3 hover:bg-gray-50 border-b border-gray-100 flex items-center justify-between transition-colors ${hasProducts ? 'text-gray-800 cursor-pointer' : 'text-gray-500 cursor-default'
                                }`}
                            >
                              <div className="flex flex-col items-center gap-2">
                                {subcat.sub_category_name}
                                {!hasProducts && <ComingSoonBadge />}
                              </div>
                            </div>

                            {/* Product List - Only show if has visible products */}
                            {hasProducts && (
                              <div className="flex flex-col pl-4">
                                {category.product_details
                                  ?.filter(
                                    (p) => p.sub_category_details === subcat._id && p.is_visible === true
                                  )
                                  .slice(0, 5)
                                  .map((product) => (
                                    <Link
                                      to={`/product/${product.seo_url}`}
                                      key={product._id}
                                      className="px-4 py-2 text-sm hover:bg-gray-50 text-gray-700 hover:text-yellow-500 transition-colors flex items-center gap-2 group/item"
                                      onClick={closeAllDropdowns}
                                    >
                                      <div className="">
                                        <img fetchpriority="high" loading="eager"
                                          src={_.get(product, "variants[0].options[0].image_names[0].url") || _.get(
                                            product,
                                            "images[0].path",
                                            "/placeholder-product.jpg"
                                          )}
                                          alt={product.name}
                                          className="w-10 h-full object-cover"
                                          onError={(e) => {
                                            e.target.src = "/placeholder-product.jpg";
                                          }}
                                        />
                                      </div>
                                      <span className="truncate">
                                        {product.name}
                                      </span>
                                      <IconHelper.RIGHT_ARROW_ICON className="text-gray-400 text-xs ml-auto opacity-0 group-hover/item:opacity-100 transition-opacity" />
                                    </Link>
                                  ))}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* View All Button - Only show if category has visible products */}
                      {hasAnyProducts && (
                        <div className="mt-2 text-center pt-4 border-t border-gray-200">
                          <Link
                            to={`/category/${category.slug}`}
                            className="inline-flex items-center gap-2 px-6 py-2 bg-gradient-to-r from-yellow-200 to-yellow-500 text-black hover:!text-black rounded-lg  transition-all duration-300 shadow-md hover:shadow-lg font-medium transform hover:scale-105"
                            onClick={closeAllDropdowns}
                          >
                            View All {category.main_category_name}
                            <IconHelper.RIGHT_ARROW_ICON className="text-sm" />
                          </Link>
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            );
          })}
      </div>

      {/* Add custom CSS for shimmer animation */}
      <style jsx>{`
        @keyframes shimmer {
          0% {
            background-position: -200px 0;
          }
          100% {
            background-position: calc(200px + 100%) 0;
          }
        }
        .animate-shimmer {
          animation: shimmer 2s infinite linear;
          background: linear-gradient(
            90deg,
            #f59e0b 0%,
            #d97706 50%,
            #f59e0b 100%
          );
          background-size: 200px 100%;
        }
      `}</style>
    </div>
  );
};

export default NavMenu;