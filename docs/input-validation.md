# Input validation and password recovery

Status as of this change. "Not re-checked" means exactly that; it is not a pass.

## What protects every field
1. Shared text field wrapper (`services/newInputGuardRules.ts`): length limit, control and bidi characters removed, number and phone fields refuse letters.
2. Shared validators (`services/newValidationRules.ts`): names, email, mobile, password, PIN, GSTIN, PAN, FSSAI, IFSC, money, counts, weights, percentages, dates, uploads.
3. Database: existing CHECK constraints, RPC checks, RLS and guard triggers. Role and approval status cannot be set by the user.
4. `supabase/new_validation_01_input_rules.sql` (applied to the live project on 2026-12-28): formats, lengths and NaN on directly written tables.

## Not done
- Per-form business rules were reworked only for sign-up, onboarding, shop profile, addresses and dates. Other forms keep their existing checks plus layers 1, 3 and 4; they were not re-checked one by one.
- Inline per-field messages, required markers, and focus/scroll to the first invalid field were not added across all forms.
- Dropdowns, toggles and chips were not inventoried; the table lists text fields.
- "Required?" is read from the field label. "Not marked" means the label does not say.
- `customer-uploads` and `product-images` rely on the bucket's declared type and size limits on the server; content sniffing is in the app only.

## Uploads
| Upload | App checks | Bucket limit |
|---|---|---|
| Chat attachments, shipment proofs, product images | content bytes, size (product images 5 MB) | 25 / 10 / 5 MB, type list |
| Manufacturer and supplier documents | content bytes, size | 10 MB, type list |
| Notebook pages | type, size; PDF inspection | 25 MB, type list |

## Before password reset can work in production (Supabase dashboard)
1. Authentication > Emails > SMTP: set up a custom SMTP sender. The built-in service only emails your organisation's team members and allows very few messages per hour.
2. Authentication > URL Configuration: Site URL = your Netlify address. Redirect URLs: `https://YOUR-SITE/reset-password`, `http://localhost:3000/reset-password`, `picklepro://reset-password`.
3. Authentication > Providers > Email: minimum password length 8. Turn on leaked password protection if your plan offers it.
4. Netlify: keep `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` set at build time. `public/_redirects` makes `/reset-password` load directly.
5. Then test with a real inbox: request, open the link, set a password, sign in with it, confirm the old one fails, open the link again.

## Database rules (applied 2026-12-28)
Verified on live: 14 triggers, bad values refused, no rows modified. Still to do: try one save per role in the app. To undo: run `new_validation_01_rollback.sql`.

## Text field inventory
| Field | Screen | Role | Input type | Required? | Validation rules |
|---|---|---|---|---|---|
| name@company.in | auth/login.tsx:703 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Email format (shared rule for reset requests) |
| Enter your password | auth/login.tsx:744 | All (sign in / sign up) | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Email format (shared rule for reset requests) |
| name@company.in | auth/login.tsx:895 | All (sign in / sign up) | email | Not marked | Max 254. Form: Email format (shared rule for reset requests) |
| Enter password | auth/login.tsx:962 | All (sign in / sign up) | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Email format (shared rule for reset requests) |
| Re-enter password | auth/login.tsx:974 | All (sign in / sign up) | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Email format (shared rule for reset requests) |
| e.g. Ananya Reddy | auth/register.tsx:597 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| ananya@example.in | auth/register.tsx:670 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| +91 98765 43210 | auth/register.tsx:695 | All (sign in / sign up) | phone | Not marked | Digits, +, space, -, ( ) only; max 16. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| Minimum 8 characters | auth/register.tsx:725 | All (sign in / sign up) | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| e.g. GreenHarvest FPO | auth/register.tsx:864 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| e.g. Suresh Naidu | auth/register.tsx:889 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| contact@fpo.in | auth/register.tsx:914 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| +91 98765 44321 | auth/register.tsx:941 | All (sign in / sign up) | phone | Not marked | Digits, +, space, -, ( ) only; max 16. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| Minimum 8 characters | auth/register.tsx:973 | All (sign in / sign up) | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| Enter 12-digit Aadhaar number | auth/register.tsx:1014 | All (sign in / sign up) | number | Not marked | Max 12; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| As per bank passbook | auth/register.tsx:1072 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| e.g. State Bank of India | auth/register.tsx:1097 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| 9 to 18 digits | auth/register.tsx:1122 | All (sign in / sign up) | number | Not marked | Digits and one decimal point only; max 15. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| Re-enter account number | auth/register.tsx:1148 | All (sign in / sign up) | number | Not marked | Digits and one decimal point only; max 15. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| SBIN0001234 | auth/register.tsx:1175 | All (sign in / sign up) | text | Not marked | Max 11; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| e.g. Chittoor Main | auth/register.tsx:1202 | All (sign in / sign up) | text | Not marked | Max 300; control characters removed. Form: Shared schema: name, email, Indian mobile, password 8+, IFSC, account 9-18 digits |
| tI18n( 'customer.home.searchPlaceholder', 'Search 56 pickles (Mango, C | customer/(tabs)/index.tsx:195 | Customer | text | Not marked | Max 300; control characters removed |
| Door no, Street name, Area | customer/addresses.tsx:200 | Customer | multiline text | Not marked | Max 2000; control characters removed. Form: Line 1 3-300, line 2 up to 300; database CHECK |
| City, State, PIN Code | customer/addresses.tsx:210 | Customer | multiline text | Not marked | Max 2000; control characters removed. Form: Line 1 3-300, line 2 up to 300; database CHECK |
| t('customer.cart.enterPromo', 'Enter AVAKAYA10') | customer/cart.tsx:316 | Customer | text | Not marked | Max 300; control characters removed |
| e.g. BAT-GON-260617-02 | customer/complaints.tsx:159 | Customer | text | Not marked | Max 300; control characters removed |
| Tell us what happened | customer/complaints.tsx:174 | Customer | multiline text | Not marked | Max 2000; control characters removed |
| Describe jar condition or package issue | customer/returns.tsx:498 | Customer | multiline text | Not marked | Max 2000; control characters removed |
| Describe what felt off regarding taste, pungency, piece texture, or af | customer/taste-feedback.tsx:561 | Customer | multiline text | Not marked | Max 2000; control characters removed |
| Search by supplier, material, or city... | manufacturer/(tabs)/newBusinessChat.tsx:206 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Search supplier name or city... | manufacturer/(tabs)/newBusinessChat.tsx:383 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('manufacturer.catalog.decisionReasonPlaceholder') | manufacturer/admin-approvals.tsx:523 | Super Admin | multiline text | Not marked | Max 2000; control characters removed |
| t('manufacturer.catalog.decisionReasonPlaceholder') | manufacturer/admin-approvals.tsx:561 | Super Admin | text | Not marked | Max 300; control characters removed |
| t('manufacturer.catalog.decisionReasonPlaceholder') | manufacturer/admin-approvals.tsx:568 | Super Admin | multiline text | Not marked | Max 2000; control characters removed |
| customValue | manufacturer/demand-forecasting.tsx:600 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Search products | manufacturer/newAdminBusinessReadiness.tsx:69 | Super Admin | text | Not marked | Max 300; control characters removed |
| Name | manufacturer/newAdminIngredientCategories.tsx:36 | Super Admin | text | Not marked | Max 300; control characters removed |
| Sort order | manufacturer/newAdminIngredientCategories.tsx:37 | Super Admin | number | Not marked | Digits and one decimal point only; max 15 |
| Optional routing note for audit trail | manufacturer/newAdminOrderRouting.tsx:240 | Super Admin | text | No | Max 300; control characters removed |
| Search by pickle or manufacturer... | manufacturer/newAdminProductMapping.tsx:109 | Super Admin | text | Not marked | Max 300; control characters removed |
| Notes | manufacturer/newAdminProductMapping.tsx:178 | Super Admin | text | Not marked | Max 300; control characters removed |
| Reason | manufacturer/newAdminProductMapping.tsx:180 | Super Admin | text | Not marked | Max 300; control characters removed |
| Report number / document / date | manufacturer/newAdminRecipeReview.tsx:185 | Super Admin | date | Not marked | Max 300 |
| Reason | manufacturer/newAdminRecipeReview.tsx:201 | Super Admin | text | Not marked | Max 300; control characters removed |
| Days | manufacturer/newAdminRecipeReview.tsx:265 | Super Admin | number | Not marked | Digits and one decimal point only; max 15 |
| Days | manufacturer/newAdminRecipeReview.tsx:267 | Super Admin | number | Not marked | Digits and one decimal point only; max 15 |
| Report number / document / date | manufacturer/newAdminRecipeReview.tsx:269 | Super Admin | date | Not marked | Max 300 |
| Name | manufacturer/newAdminRecipeReview.tsx:271 | Super Admin | text | Not marked | Max 300; control characters removed |
| Document note (required for Needs Resubmission) | manufacturer/newAdminSupplierApprovals.tsx:456 | Super Admin | text | Yes | Max 300; control characters removed |
| Reason (shown to the supplier) | manufacturer/newAdminSupplierApprovals.tsx:502 | Super Admin | multiline text | Not marked | Max 2000; control characters removed |
| Internal admin notes (not shown to the supplier) | manufacturer/newAdminSupplierApprovals.tsx:528 | Super Admin | text | Not marked | Max 300; control characters removed |
| Reason / correction request (required to reject or request documents) | manufacturer/newAdminSupplierApprovals.tsx:535 | Super Admin | multiline text | Yes | Max 2000; control characters removed |
| Combo name | manufacturer/newComboOffers.tsx:115 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Description | manufacturer/newComboOffers.tsx:116 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| Combo selling price (₹) | manufacturer/newComboOffers.tsx:148 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Start date (optional, YYYY-MM-DD) | manufacturer/newComboOffers.tsx:150 | Manufacturer | date | No | Max 300 |
| End date (optional, YYYY-MM-DD) | manufacturer/newComboOffers.tsx:151 | Manufacturer | date | No | Max 300 |
| e.g. Raw Green Mangoes (Avakaya grade) | manufacturer/newCreateOpenRequest.tsx:96 | Manufacturer | text | Not marked | Max 300; control characters removed |
| 500 | manufacturer/newCreateOpenRequest.tsx:123 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. Grade A Farm Fresh | manufacturer/newCreateOpenRequest.tsx:150 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Detailed ingredient requirements... | manufacturer/newCreateOpenRequest.tsx:161 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| Plant address or warehouse location | manufacturer/newCreateOpenRequest.tsx:189 | Manufacturer | text | Not marked | Max 300; control characters removed |
| YYYY-MM-DD | manufacturer/newCreateOpenRequest.tsx:201 | Manufacturer | date | Not marked | Max 300 |
| Optional | manufacturer/newCreateOpenRequest.tsx:211 | Manufacturer | number | No | Digits and one decimal point only; max 15 |
| Description (at least 10 characters) | manufacturer/newCustomerHomeManagement.tsx:97 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| Promo line (optional, 160 characters) | manufacturer/newCustomerHomeManagement.tsx:98 | Manufacturer | text | No | Max 300; control characters removed |
| Reason (required to reject or cancel) | manufacturer/newCustomerOrderDetails.tsx:355 | Manufacturer | text | Yes | Max 300; control characters removed |
| e.g., DTDC, Delhivery, or In-House Van | manufacturer/newCustomerOrderDetails.tsx:499 | Manufacturer | text | Not marked | Max 300; control characters removed |
| e.g., TRK-984210 | manufacturer/newCustomerOrderDetails.tsx:507 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Sealed jars, leak-proof packaging verified | manufacturer/newCustomerOrderDetails.tsx:515 | Manufacturer | text | Not marked | Max 300; control characters removed |
| e.g., Handed to customer at gate / POD signed | manufacturer/newCustomerOrderDetails.tsx:585 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Search customer orders | manufacturer/newCustomerOrders.tsx:503 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Filter pickle varieties... | manufacturer/newCustomerOrders.tsx:760 | Manufacturer | text | Not marked | Max 300; control characters removed |
| 0 | manufacturer/newJarPackaging.tsx:84 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| qtyKg | manufacturer/newLeftoverStock.tsx:49 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| batchId | manufacturer/newLeftoverStock.tsx:52 | Manufacturer | text | Not marked | Max 300; control characters removed |
| mfgDate | manufacturer/newLeftoverStock.tsx:55 | Manufacturer | date | Not marked | Max 300 |
| expiryDate | manufacturer/newLeftoverStock.tsx:58 | Manufacturer | date | Not marked | Max 300 |
| reportingPeriod | manufacturer/newLeftoverStock.tsx:61 | Manufacturer | text | Not marked | Max 300; control characters removed |
| notes | manufacturer/newLeftoverStock.tsx:64 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| e.g. 365 | manufacturer/newMakeAvailable.tsx:94 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| receivedQty | manufacturer/newMaterialReceiving.tsx:525 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| acceptedQty | manufacturer/newMaterialReceiving.tsx:534 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| rejectedQty | manufacturer/newMaterialReceiving.tsx:543 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| damagedQty | manufacturer/newMaterialReceiving.tsx:552 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. Damaged pods / high moisture | manufacturer/newMaterialReceiving.tsx:564 | Manufacturer | text | Not marked | Max 300; control characters removed |
| storageLoc | manufacturer/newMaterialReceiving.tsx:575 | Manufacturer | text | Not marked | Max 300; control characters removed |
| supplierLot | manufacturer/newMaterialReceiving.tsx:583 | Manufacturer | text | Not marked | Max 300; control characters removed |
| YYYY-MM-DD | manufacturer/newMaterialReceiving.tsx:591 | Manufacturer | date | Not marked | Max 300 |
| expiryDate | manufacturer/newMaterialReceiving.tsx:600 | Manufacturer | date | Not marked | Max 300 |
| kg | manufacturer/newMrpPlanner.tsx:53 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Search ingredient | manufacturer/newOpeningStock.tsx:53 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Counted quantity | manufacturer/newOpeningStock.tsx:58 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Unit cost ₹ (optional) | manufacturer/newOpeningStock.tsx:59 | Manufacturer | number | No | Digits and one decimal point only; max 15 |
| Expiry date YYYY-MM-DD (optional) | manufacturer/newOpeningStock.tsx:60 | Manufacturer | date | No | Max 300 |
| Storage location (optional) | manufacturer/newOpeningStock.tsx:61 | Manufacturer | text | No | Max 300; control characters removed |
| Supplier name (optional) | manufacturer/newOpeningStock.tsx:62 | Manufacturer | text | No | Max 300; control characters removed |
| Count evidence: sheet ref, date, counted by (min 10 chars) | manufacturer/newOpeningStock.tsx:63 | Manufacturer | date | Not marked | Max 300 |
| Search by pickle name (e.g. Chicken Pickle, Avakaya)... | manufacturer/newOutStockManagement.tsx:503 | Manufacturer | text | Not marked | Max 300; control characters removed |
| packetCount | manufacturer/newOutletOffers.tsx:89 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| pricePerPacket | manufacturer/newOutletOffers.tsx:92 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Jar size (as in stock, e.g. 500g) | manufacturer/newOutletOrders.tsx:109 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Jars | manufacturer/newOutletOrders.tsx:110 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Unit price per jar (₹) | manufacturer/newOutletOrders.tsx:111 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Saleable stock (kg) | manufacturer/newPacketCalculator.tsx:21 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Packets | manufacturer/newPacketCalculator.tsx:35 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Recall reason (required) | manufacturer/newPreservationManagement.tsx:108 | Manufacturer | text | Yes | Max 300; control characters removed |
| `${k[0].toUpperCase()}${k.slice(1)} cost for the batch (₹)` | manufacturer/newPricePublish.tsx:92 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Finished quantity of the batch (kg) | manufacturer/newPricePublish.tsx:94 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Custom gross margin (%) | manufacturer/newPricePublish.tsx:101 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| New price (₹, whole rupees) | manufacturer/newPricePublish.tsx:112 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Reason for this price change | manufacturer/newPricePublish.tsx:117 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Pack size (optional, e.g. 500 g) | manufacturer/newProductCostInputs.tsx:83 | Manufacturer | text | No | Max 300; control characters removed |
| Amount in ₹ (actual) | manufacturer/newProductCostInputs.tsx:84 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Evidence reference (min 10 characters) | manufacturer/newProductCostInputs.tsx:85 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Review note (required to reject) | manufacturer/newProductCostInputs.tsx:90 | Manufacturer | text | Yes | Max 300; control characters removed |
| New price (₹, whole rupees) | manufacturer/newProductPricing.tsx:87 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. 43 | manufacturer/newQualityFinishedStock.tsx:98 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| 0 | manufacturer/newQualityFinishedStock.tsx:103 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. 365 | manufacturer/newRecipeForm.tsx:80 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. 7 | manufacturer/newRecipeForm.tsx:82 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. trial record, lab report no. (10+ characters to save) | manufacturer/newRecipeForm.tsx:84 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Preparation and preservation steps | manufacturer/newRecipeForm.tsx:86 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| Material name | manufacturer/newRecipeForm.tsx:95 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Qty | manufacturer/newRecipeForm.tsx:96 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Search pickle recipe | manufacturer/newRecipeManagement.tsx:113 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Planned output (kg) | manufacturer/newRecipeTemplateDetails.tsx:119 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Search by pickle name or template code... | manufacturer/newRecipeTemplates.tsx:53 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Outlet name | manufacturer/newRegisteredShops.tsx:82 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Contact person | manufacturer/newRegisteredShops.tsx:83 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Phone | manufacturer/newRegisteredShops.tsx:84 | Manufacturer | phone | Not marked | Digits, +, space, -, ( ) only; max 16 |
| Address | manufacturer/newRegisteredShops.tsx:85 | Manufacturer | text | Not marked | Max 300; control characters removed |
| City | manufacturer/newRegisteredShops.tsx:86 | Manufacturer | text | Not marked | Max 300; control characters removed |
| `Jars to move (max ${pick.availableJars})` | manufacturer/newShopOutletStock.tsx:77 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Price per kg for shop owners (₹) | manufacturer/newShopOutletStock.tsx:78 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. 40 | manufacturer/newStartProduction.tsx:195 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Search pickles | manufacturer/newStartProduction.tsx:257 | Manufacturer | text | Not marked | Max 300; control characters removed |
| City Filter | manufacturer/newSupplierHub.tsx:217 | Manufacturer | text | Not marked | Max 300; control characters removed |
| State Filter | manufacturer/newSupplierHub.tsx:225 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Min Available (KG) | manufacturer/newSupplierHub.tsx:236 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Max Price / KG (INR) | manufacturer/newSupplierHub.tsx:245 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| `Required Quantity (${unitMeta.pluralLabel}) * (Max ${stockLeft} ${uni | manufacturer/newSupplierIngredientDetails.tsx:301 | Manufacturer | number | Yes | Digits and one decimal point only; max 15 |
| Desired Purchase Date (YYYY-MM-DD) * | manufacturer/newSupplierIngredientDetails.tsx:310 | Manufacturer | date | Yes | Max 300 |
| Desired Delivery Date (YYYY-MM-DD) * | manufacturer/newSupplierIngredientDetails.tsx:317 | Manufacturer | date | Yes | Max 300 |
| Required Quality Grade | manufacturer/newSupplierIngredientDetails.tsx:324 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Manufacturer Delivery Location * | manufacturer/newSupplierIngredientDetails.tsx:330 | Manufacturer | text | Yes | Max 300; control characters removed |
| Additional Requirements (optional) | manufacturer/newSupplierIngredientDetails.tsx:336 | Manufacturer | multiline text | No | Max 2000; control characters removed |
| t('manufacturer.catalog.decisionReasonPlaceholder') | manufacturer/taste-approvals.tsx:135 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('actions.search') | manufacturer/taste-complaint-classification.tsx:353 | Manufacturer | text | Not marked | Max 300; control characters removed |
| e.g. R. Prasad (QA Lead) | manufacturer/taste-complaint-classification.tsx:653 | Manufacturer | text | Not marked | Max 300; control characters removed |
| e.g. BAT-AVA-260610-02 | manufacturer/taste-complaint-classification.tsx:662 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('manufacturer.complaints.notePlaceholder') | manufacturer/taste-complaint-classification.tsx:671 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('manufacturer.complaints.notePlaceholder') | manufacturer/taste-complaint-classification.tsx:680 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| t('manufacturer.batchDetails.correctivePlaceholder') | manufacturer/taste-complaint-classification.tsx:690 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('manufacturer.complaints.notePlaceholder') | manufacturer/taste-complaint-classification.tsx:718 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('actions.search') | manufacturer/taste-submissions.tsx:171 | Manufacturer | text | Not marked | Max 300; control characters removed |
| e.g. mango, garlic | manufacturer/taste-submissions.tsx:258 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Optional selling price (₹/kg) | manufacturer/tools/cost-simulator.tsx:392 | Manufacturer | number | No | Digits and one decimal point only; max 15 |
| Search by batch code or pickle name... | manufacturer/tools/cost-simulator.tsx:437 | Manufacturer | text | Not marked | Max 300; control characters removed |
| recipeVersion | manufacturer/tools/cost-simulator.tsx:538 | Manufacturer | text | Not marked | Max 300; control characters removed |
| targetQuantityKgStr | manufacturer/tools/cost-simulator.tsx:542 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| customJarsOverride !== null ? customJarsOverride : String(finishedJars | manufacturer/tools/cost-simulator.tsx:574 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| manufacturingLocation | manufacturer/tools/cost-simulator.tsx:583 | Manufacturer | text | Not marked | Max 300; control characters removed |
| e.g. Turmeric Powder | manufacturer/tools/cost-simulator.tsx:742 | Manufacturer | text | Not marked | Max 300; control characters removed |
| 10 | manufacturer/tools/cost-simulator.tsx:753 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| 150 | manufacturer/tools/cost-simulator.tsx:764 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. Rythu Seva FPO | manufacturer/tools/cost-simulator.tsx:776 | Manufacturer | text | Not marked | Max 300; control characters removed |
| ... | manufacturer/tools/cost-simulator.tsx:797 | Manufacturer | text | Not marked | Max 300; control characters removed |
| 1200 | manufacturer/tools/cost-simulator.tsx:806 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| ... | manufacturer/tools/cost-simulator.tsx:852 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| e.g. Sales Register — Jan to Dec | manufacturer/tools/notebook-digitization.tsx:927 | Manufacturer | text | Not marked | Max 300; control characters removed |
| String(idx + 1) | manufacturer/tools/notebook-digitization.tsx:1133 | Manufacturer | text | Not marked | Max 300; control characters removed |
| DD-MM-YY | manufacturer/tools/notebook-digitization.tsx:1142 | Manufacturer | date | Not marked | Max 300 |
| Jan | manufacturer/tools/notebook-digitization.tsx:1151 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('manufacturer.notebookOcr.customerName') | manufacturer/tools/notebook-digitization.tsx:1176 | Manufacturer | text | Not marked | Max 300; control characters removed |
| t('manufacturer.notebookOcr.product') | manufacturer/tools/notebook-digitization.tsx:1185 | Manufacturer | text | Not marked | Max 300; control characters removed |
| String(entry.quantity) | manufacturer/tools/notebook-digitization.tsx:1198 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| kg | manufacturer/tools/notebook-digitization.tsx:1211 | Manufacturer | text | Not marked | Max 300; control characters removed |
| String(entry.unitPrice) | manufacturer/tools/notebook-digitization.tsx:1222 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| String(entry.totalAmount) | manufacturer/tools/notebook-digitization.tsx:1239 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Optional note / payment remark | manufacturer/tools/notebook-digitization.tsx:1255 | Manufacturer | text | No | Max 300; control characters removed |
| ef.value | manufacturer/tools/notebook-digitization.tsx:1268 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Enter new password | reset-password.tsx:289 | All | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Recovery session required; password 8-72, match |
| Re-enter new password | reset-password.tsx:321 | All | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Recovery session required; password 8-72, match |
| name@company.in | reset-password.tsx:385 | All | email | Not marked | Max LIMITS.email; control characters removed. Form: Recovery session required; password 8-72, match |
| Explain what you are sharing | shared/chat-attachment.tsx:205 | Shared | multiline text | Not marked | Max 2000; control characters removed |
| Owner name | shop-owner/(tabs)/newMyShop.tsx:46 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| Mobile number | shop-owner/(tabs)/newMyShop.tsx:47 | Shop Owner | phone | Not marked | Digits, +, space, -, ( ) only; max 16. Form: Same as shop registration; GSTIN format when changed |
| Email | shop-owner/(tabs)/newMyShop.tsx:48 | Shop Owner | email | Not marked | Max 254. Form: Same as shop registration; GSTIN format when changed |
| Alternate contact (optional) | shop-owner/(tabs)/newMyShop.tsx:49 | Shop Owner | phone | No | Digits, +, space, -, ( ) only; max 16. Form: Same as shop registration; GSTIN format when changed |
| Shop name | shop-owner/(tabs)/newMyShop.tsx:53 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| Shop number / ID (must be unique) | shop-owner/(tabs)/newMyShop.tsx:54 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| Address | shop-owner/(tabs)/newMyShop.tsx:57 | Shop Owner | multiline text | Not marked | Max 2000; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| City | shop-owner/(tabs)/newMyShop.tsx:58 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| State | shop-owner/(tabs)/newMyShop.tsx:59 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| PIN code | shop-owner/(tabs)/newMyShop.tsx:60 | Shop Owner | number | Not marked | Digits and one decimal point only; max 15. Form: Same as shop registration; GSTIN format when changed |
| Shop location / landmark | shop-owner/(tabs)/newMyShop.tsx:61 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| GST number (optional) | shop-owner/(tabs)/newMyShop.tsx:62 | Shop Owner | text | No | Max 300; control characters removed. Form: Same as shop registration; GSTIN format when changed |
| Packets | shop-owner/(tabs)/newShopStock.tsx:55 | Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| mv.type === 'WRITTEN_OFF' ? 'Reason (required)' : 'Note (optional)' | shop-owner/(tabs)/newShopStock.tsx:56 | Shop Owner | text | Yes | Max 300; control characters removed |
| Received, good | shop-owner/newShopOrderTracking.tsx:120 | Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Damaged | shop-owner/newShopOrderTracking.tsx:121 | Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| What was wrong? | shop-owner/newShopOrderTracking.tsx:124 | Shop Owner | multiline text | Not marked | Max 2000; control characters removed |
| Note (optional) | shop-owner/newShopOrderTracking.tsx:129 | Shop Owner | text | No | Max 300; control characters removed |
| Packets | shop-owner/newShopPickleDetails.tsx:94 | Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Delivery address | shop-owner/newShopPickleDetails.tsx:121 | Shop Owner | multiline text | Not marked | Max 2000; control characters removed |
| Notes for the manufacturer (optional) | shop-owner/newShopPickleDetails.tsx:122 | Shop Owner | multiline text | No | Max 2000; control characters removed |
| Packets received | shop-owner/newShopReceiveStock.tsx:54 | Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| What went wrong? (required) | shop-owner/newShopReceiveStock.tsx:55 | Shop Owner | multiline text | Yes | Max 2000; control characters removed |
| Overall note (optional) | shop-owner/newShopReceiveStock.tsx:59 | Shop Owner | multiline text | No | Max 2000; control characters removed |
| Delivery address | shop-owner/newShopRequestBasket.tsx:66 | Shop Owner | multiline text | Not marked | Max 2000; control characters removed |
| Notes for the manufacturer (optional) | shop-owner/newShopRequestBasket.tsx:67 | Shop Owner | multiline text | No | Max 2000; control characters removed |
| Ingredient Name * | supplier/newAddIngredient.tsx:284 | Supplier | text | Yes | Max 300; control characters removed |
| `Available Quantity (${unitMeta.pluralLabel}) *` | supplier/newAddIngredient.tsx:311 | Supplier | number | Yes | Digits and one decimal point only; max 15 |
| `Price per ${unitMeta.singularLabel} (INR, optional)` | supplier/newAddIngredient.tsx:320 | Supplier | number | No | Digits and one decimal point only; max 15 |
| Minimum order quantity (kg, optional) | supplier/newAddIngredient.tsx:329 | Supplier | number | No | Digits and one decimal point only; max 15 |
| qualityGrade === 'Custom Grade' ? 'Custom Quality Specifications *' :  | supplier/newAddIngredient.tsx:344 | Supplier | multiline text | Yes | Max 2000; control characters removed |
| Available From Date (YYYY-MM-DD) * | supplier/newAddIngredient.tsx:356 | Supplier | date | Yes | Max 300 |
| Detailed Ingredient Description | supplier/newAddIngredient.tsx:370 | Supplier | multiline text | Not marked | Max 2000; control characters removed |
| Godown / Warehouse Name * | supplier/newAddIngredient.tsx:406 | Supplier | text | Yes | Max 300; control characters removed |
| Godown Location / Full Address * | supplier/newAddIngredient.tsx:415 | Supplier | text | Yes | Max 300; control characters removed |
| City * | supplier/newAddIngredient.tsx:426 | Supplier | text | Yes | Max 300; control characters removed |
| State * | supplier/newAddIngredient.tsx:437 | Supplier | text | Yes | Max 300; control characters removed |
| Postal Code (optional) | supplier/newAddIngredient.tsx:448 | Supplier | text | No | Max 300; control characters removed |
| Vehicle no. / LR no. / courier reference (required) | supplier/newDeliveryDetails.tsx:72 | Supplier | text | Yes | Max 300; control characters removed |
| Note (optional) | supplier/newDeliveryDetails.tsx:73 | Supplier | text | No | Max 300; control characters removed |
| `Quantity (max ${l.availableKg} kg)` | supplier/newGodownDetail.tsx:121 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Godown name | supplier/newGodownDetail.tsx:148 | Supplier | text | Not marked | Max 300; control characters removed |
| Address | supplier/newGodownDetail.tsx:149 | Supplier | text | Not marked | Max 300; control characters removed |
| City | supplier/newGodownDetail.tsx:150 | Supplier | text | Not marked | Max 300; control characters removed |
| State | supplier/newGodownDetail.tsx:151 | Supplier | text | Not marked | Max 300; control characters removed |
| Postal code | supplier/newGodownDetail.tsx:152 | Supplier | text | Not marked | Max 300; control characters removed |
| Contact person | supplier/newGodownDetail.tsx:153 | Supplier | text | Not marked | Max 300; control characters removed |
| Contact number | supplier/newGodownDetail.tsx:154 | Supplier | phone | Not marked | Digits, +, space, -, ( ) only; max 16 |
| Storage capacity (kg) | supplier/newGodownDetail.tsx:155 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Godown type | supplier/newGodownDetail.tsx:156 | Supplier | text | Not marked | Max 300; control characters removed |
| Registration details | supplier/newGodownDetail.tsx:157 | Supplier | multiline text | Not marked | Max 2000; control characters removed |
| Godown / Warehouse Name * | supplier/newGodowns.tsx:134 | Supplier | text | Yes | Max 300; control characters removed |
| Full Address * | supplier/newGodowns.tsx:140 | Supplier | text | Yes | Max 300; control characters removed |
| City * | supplier/newGodowns.tsx:148 | Supplier | text | Yes | Max 300; control characters removed |
| State * | supplier/newGodowns.tsx:151 | Supplier | text | Yes | Max 300; control characters removed |
| Postal Code (optional) | supplier/newGodowns.tsx:154 | Supplier | text | No | Max 300; control characters removed |
| e.g. 500 | supplier/newIncomingRequestDetails.tsx:159 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. 45 | supplier/newIncomingRequestDetails.tsx:170 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Describe your stock availability, quality guarantees or delivery terms | supplier/newIncomingRequestDetails.tsx:181 | Supplier | multiline text | Not marked | Max 2000; control characters removed |
| Search by ingredient, category or location... | supplier/newIncomingRequests.tsx:214 | Supplier | text | Not marked | Max 300; control characters removed |
| e.g. 500 | supplier/newIncomingRequests.tsx:512 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| e.g. 42 | supplier/newIncomingRequests.tsx:523 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Detail your lot availability, delivery dispatch date, quality guarante | supplier/newIncomingRequests.tsx:535 | Supplier | date | Not marked | Max 300 |
| Transporter name | supplier/newManageDelivery.tsx:121 | Supplier | text | Not marked | Max 300; control characters removed |
| Vehicle number | supplier/newManageDelivery.tsx:122 | Supplier | text | Not marked | Max 300; control characters removed |
| Tracking reference / LR number | supplier/newManageDelivery.tsx:123 | Supplier | text | Not marked | Max 300; control characters removed |
| Expected arrival (YYYY-MM-DD) | supplier/newManageDelivery.tsx:124 | Supplier | date | Not marked | Max 300 |
| `Prepared quantity (${sh.unit})` | supplier/newManageDelivery.tsx:127 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| `Actual delivered quantity (${sh.unit}) — required` | supplier/newManageDelivery.tsx:128 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Packaging details | supplier/newManageDelivery.tsx:129 | Supplier | multiline text | Not marked | Max 2000; control characters removed |
| Remarks (optional) | supplier/newManageDelivery.tsx:130 | Supplier | multiline text | No | Max 2000; control characters removed |
| Search manufacturer, material, or location... | supplier/newSupplierChatInbox.tsx:107 | Supplier | text | Not marked | Max 300; control characters removed |
| `Available Quantity (${stockUnitMeta.pluralLabel})` | supplier/newSupplierHubDashboard.tsx:628 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Adjustment Note (optional) | supplier/newSupplierHubDashboard.tsx:682 | Supplier | text | No | Max 300; control characters removed |
| Amount (Rs.) | supplier/newSupplierInvoices.tsx:140 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Reference (UTR / cheque no.) | supplier/newSupplierInvoices.tsx:142 | Supplier | text | Not marked | Max 300; control characters removed |
| Credit days (1 to 180) | supplier/newSupplierOrderDetail.tsx:112 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Reason for declining | supplier/newSupplierOrderDetail.tsx:125 | Supplier | text | Not marked | Max 300; control characters removed |
| `Shipment quantity (${po.unit})` | supplier/newSupplierOrderDetail.tsx:151 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| Tax rate (%) | supplier/newSupplierOrderDetail.tsx:219 | Supplier | number | Not marked | Digits and one decimal point only; max 15 |
| GSTIN (if registered) | supplier/newVerificationStatus.tsx:287 | Supplier | text | Not marked | Max 300; control characters removed |
| PAN | supplier/newVerificationStatus.tsx:288 | Supplier | text | Not marked | Max 300; control characters removed |
| FSSAI / Registration No. (if applicable) | supplier/newVerificationStatus.tsx:289 | Supplier | text | Not marked | Max 300; control characters removed |
| (generic field component) | c/common/Input.tsx:53 | Shared | multiline text | Not marked | Max 2000; control characters removed |
| placeholder | c/common/SearchBar.tsx:45 | Shared | text | Not marked | Max 300; control characters removed |
| searchPlaceholder | c/common/newAdminApprovalsChrome.tsx:196 | Shared | text | Not marked | Max 300; control characters removed |
| stagedFile ? 'Add optional caption...' : `Message ${counterpartyName}. | c/common/newBusinessChatWorkspace.tsx:1215 | Shared | text | No | Max 4000; control characters removed |
| e.g., Raw Green Mango (Totapuri), Guntur Mirchi | c/common/newChatQuotationCards.tsx:524 | Shared | text | Not marked | Max 300; control characters removed |
| e.g., 500 | c/common/newChatQuotationCards.tsx:535 | Shared | number | Not marked | Digits and one decimal point only; max 15 |
| Grade A / Export | c/common/newChatQuotationCards.tsx:565 | Shared | text | Not marked | Max 300; control characters removed |
| Optional | c/common/newChatQuotationCards.tsx:575 | Shared | number | No | Digits and one decimal point only; max 15 |
| 2026-05-15 | c/common/newChatQuotationCards.tsx:589 | Shared | date | Not marked | Max 300 |
| 2026-05-20 | c/common/newChatQuotationCards.tsx:599 | Shared | date | Not marked | Max 300 |
| Packaging, moisture level, transport or payment notes... | c/common/newChatQuotationCards.tsx:610 | Shared | multiline text | Not marked | Max 2000; control characters removed |
| e.g., 68 | c/common/newChatQuotationCards.tsx:822 | Shared | number | Not marked | Digits and one decimal point only; max 15 |
| e.g., 500 | c/common/newChatQuotationCards.tsx:835 | Shared | number | Not marked | Digits and one decimal point only; max 15 |
| Grade A Fresh Harvest | c/common/newChatQuotationCards.tsx:847 | Shared | text | Not marked | Max 300; control characters removed |
| 0 | c/common/newChatQuotationCards.tsx:856 | Shared | number | Not marked | Digits and one decimal point only; max 15 |
| 0 | c/common/newChatQuotationCards.tsx:859 | Shared | number | Not marked | Digits and one decimal point only; max 15 |
| 15 | c/common/newChatQuotationCards.tsx:862 | Shared | number | Not marked | Digits and one decimal point only; max 15 |
| e.g., Dispatch within 48 hrs via covered tempo | c/common/newChatQuotationCards.tsx:865 | Shared | text | Not marked | Max 300; control characters removed |
| e.g., GST included, 30% advance on dispatch, moisture < 10%... | c/common/newChatQuotationCards.tsx:874 | Shared | multiline text | Not marked | Max 2000; control characters removed |
| Derived from Purchase Order | c/common/newSupplierPaymentRequestModal.tsx:281 | Shared | text | Not marked | Max 300; control characters removed |
| e.g. Final agreed payment for 50 kg Raw Mango @ ₹17/kg | c/common/newSupplierPaymentRequestModal.tsx:311 | Shared | text | Not marked | Max 300; control characters removed |
| Optional invoice note, batch/lot reference, or dispatch schedule | c/common/newSupplierPaymentRequestModal.tsx:321 | Shared | multiline text | No | Max 2000; control characters removed |
| Enter 6-digit OTP | c/manufacturer/ManufacturerOnboardingWizard.tsx:850 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| e.g. K. Narayana | c/manufacturer/ManufacturerOnboardingWizard.tsx:889 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| owner@company.in | c/manufacturer/ManufacturerOnboardingWizard.tsx:901 | Manufacturer | email | Not marked | Max 254. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| +91 98765 44321 | c/manufacturer/ManufacturerOnboardingWizard.tsx:915 | Manufacturer | phone | Not marked | Digits, +, space, -, ( ) only; max 16. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| t('auth.passwordPlaceholder') | c/manufacturer/ManufacturerOnboardingWizard.tsx:931 | Manufacturer | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| t('auth.confirmPassword') | c/manufacturer/ManufacturerOnboardingWizard.tsx:948 | Manufacturer | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| e.g. Sri Lakshmi Foods | c/manufacturer/ManufacturerOnboardingWizard.tsx:993 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| UDYAM-TS-02-... | c/manufacturer/ManufacturerOnboardingWizard.tsx:1024 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| 2018 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1034 | Manufacturer | number | Not marked | Max 4; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| AABCS1429B | c/manufacturer/ManufacturerOnboardingWizard.tsx:1049 | Manufacturer | text | Not marked | Max 10; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| 36AABCS1429B1Z5 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1061 | Manufacturer | text | Not marked | Max 15; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Building, street, industrial estate | c/manufacturer/ManufacturerOnboardingWizard.tsx:1075 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Telangana | c/manufacturer/ManufacturerOnboardingWizard.tsx:1088 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Medchal-Malkajgiri | c/manufacturer/ManufacturerOnboardingWizard.tsx:1098 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Hyderabad | c/manufacturer/ManufacturerOnboardingWizard.tsx:1111 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| 500055 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1121 | Manufacturer | number | Not marked | Max 6; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Plot / shed address where pickles are cured & packed | c/manufacturer/ManufacturerOnboardingWizard.tsx:1143 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| K. Narayana | c/manufacturer/ManufacturerOnboardingWizard.tsx:1156 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Managing Partner | c/manufacturer/ManufacturerOnboardingWizard.tsx:1166 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| +91 98480 12345 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1178 | Manufacturer | phone | Not marked | Digits, +, space, -, ( ) only; max 16. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Sri Lakshmi Foods | c/manufacturer/ManufacturerOnboardingWizard.tsx:1214 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| State Bank of India | c/manufacturer/ManufacturerOnboardingWizard.tsx:1225 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Jeedimetla | c/manufacturer/ManufacturerOnboardingWizard.tsx:1235 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| 9 to 18 digits | c/manufacturer/ManufacturerOnboardingWizard.tsx:1247 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Re-enter account no. | c/manufacturer/ManufacturerOnboardingWizard.tsx:1258 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| SBIN0004123 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1270 | Manufacturer | text | Not marked | Max 11; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| Or specify exact daily/monthly capacity (e.g. 850 kg/shift) | c/manufacturer/ManufacturerOnboardingWizard.tsx:1334 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| 13624012000481 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1346 | Manufacturer | number | Not marked | Max 14; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| 2028-03-31 | c/manufacturer/ManufacturerOnboardingWizard.tsx:1358 | Manufacturer | date | Not marked | Max 300. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| e.g. 12 months sealed ambient, 6 months refrigerated once opened | c/manufacturer/ManufacturerOnboardingWizard.tsx:1388 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| e.g. FPO raw mangoes (Chittoor), cold-pressed groundnut oil (Anantapur | c/manufacturer/ManufacturerOnboardingWizard.tsx:1399 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| e.g. ISO 22000:2018, HACCP, GMP | c/manufacturer/ManufacturerOnboardingWizard.tsx:1411 | Manufacturer | text | Not marked | Max 300; control characters removed. Form: Shared schema: names, GSTIN, PAN, FSSAI + expiry, PIN, mobile, IFSC, lengths; database rules* |
| YYYY-MM-DD | c/manufacturer/newBatchMaturationPanel.tsx:80 | Manufacturer | date | Not marked | Max 300 |
| YYYY-MM-DD | c/manufacturer/newBatchMaturationPanel.tsx:82 | Manufacturer | date | Not marked | Max 300 |
| YYYY-MM-DD | c/manufacturer/newBatchMaturationPanel.tsx:85 | Manufacturer | date | Not marked | Max 300 |
| Other ingredient cost for this batch (₹) | c/manufacturer/newBatchPricingPanel.tsx:98 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| `${e.name} for this batch (₹)` | c/manufacturer/newBatchPricingPanel.tsx:100 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Custom gross margin (%) | c/manufacturer/newBatchPricingPanel.tsx:109 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Jar, lid, label and packing per jar (₹) | c/manufacturer/newBatchPricingPanel.tsx:115 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| `Selling price (₹) · now ${money(r.currentPrice)}` | c/manufacturer/newBatchPricingPanel.tsx:118 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| Confirm this batch was produced to your recipe (required) | c/manufacturer/newBatchRecipeLinkCard.tsx:32 | Manufacturer | multiline text | Yes | Max 2000; control characters removed |
| Shelf life in days | c/manufacturer/newBatchShelfLifeCard.tsx:33 | Manufacturer | number | Not marked | Digits and one decimal point only; max 15 |
| How was it determined? (stability record, lab report…) | c/manufacturer/newBatchShelfLifeCard.tsx:35 | Manufacturer | text | Not marked | Max 300; control characters removed |
| Custom range start date | c/manufacturer/newManufacturerAnalyticsDashboard.tsx:216 | Manufacturer | date | Not marked | Max 300 |
| Custom range end date | c/manufacturer/newManufacturerAnalyticsDashboard.tsx:227 | Manufacturer | date | Not marked | Max 300 |
| placeholder | c/manufacturer/newMfgUi.tsx:125 | Manufacturer | text | Not marked | Max 300; control characters removed |
| placeholder | c/manufacturer/newMfgUi.tsx:133 | Manufacturer | multiline text | Not marked | Max 2000; control characters removed |
| Reason (required) | c/manufacturer/newMfgUi.tsx:149 | Manufacturer | multiline text | Yes | Max 2000; control characters removed |
| Approve / suggest | c/shopbiz/newDirectShopRequests.tsx:88 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Send now | c/shopbiz/newDirectShopRequests.tsx:89 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Courier or vehicle (required to dispatch) | c/shopbiz/newDirectShopRequests.tsx:110 | Manufacturer / Shop Owner | text | Yes | Max 300; control characters removed |
| Tracking / vehicle number (optional) | c/shopbiz/newDirectShopRequests.tsx:111 | Manufacturer / Shop Owner | text | No | Max 300; control characters removed |
| `Packets (up to ${cap})` | c/shopbiz/newFulfilManufacturerPanels.tsx:125 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Best before, days from production | c/shopbiz/newFulfilManufacturerPanels.tsx:126 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| `Packets you cannot supply (0 to ${max})` | c/shopbiz/newFulfilManufacturerPanels.tsx:165 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Reason for the shop owner | c/shopbiz/newFulfilManufacturerPanels.tsx:166 | Manufacturer / Shop Owner | multiline text | Not marked | Max 2000; control characters removed |
| Packed | c/shopbiz/newFulfilManufacturerPanels.tsx:198 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Tracking number (optional) | c/shopbiz/newFulfilManufacturerPanels.tsx:237 | Manufacturer / Shop Owner | text | No | Max 300; control characters removed |
| method === 'OWN_VEHICLE' ? 'Vehicle or driver' : 'Courier or transport | c/shopbiz/newFulfilManufacturerPanels.tsx:256 | Manufacturer / Shop Owner | text | Not marked | Max 300; control characters removed |
| Tracking number (optional) | c/shopbiz/newFulfilManufacturerPanels.tsx:257 | Manufacturer / Shop Owner | text | No | Max 300; control characters removed |
| Dispatch date | c/shopbiz/newFulfilManufacturerPanels.tsx:258 | Manufacturer / Shop Owner | date | Not marked | Max 300 |
| Expected delivery | c/shopbiz/newFulfilManufacturerPanels.tsx:258 | Manufacturer / Shop Owner | text | Not marked | Max 300; control characters removed |
| Notes for the shop (optional) | c/shopbiz/newFulfilManufacturerPanels.tsx:259 | Manufacturer / Shop Owner | multiline text | No | Max 2000; control characters removed |
| x.response ? 'Change your answer' : 'How will you settle this?' | c/shopbiz/newFulfilManufacturerPanels.tsx:293 | Manufacturer / Shop Owner | multiline text | Not marked | Max 2000; control characters removed |
| Packets | c/shopbiz/newShopBizManufacturerDialogs.tsx:93 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Price per kg (₹) | c/shopbiz/newShopBizManufacturerDialogs.tsx:94 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Delivery charges (₹) | c/shopbiz/newShopBizManufacturerDialogs.tsx:100 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Discount (₹) | c/shopbiz/newShopBizManufacturerDialogs.tsx:101 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Tax % (if applicable) | c/shopbiz/newShopBizManufacturerDialogs.tsx:104 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Valid for (days) | c/shopbiz/newShopBizManufacturerDialogs.tsx:105 | Manufacturer / Shop Owner | number | Not marked | Digits and one decimal point only; max 15 |
| Preparation finished by | c/shopbiz/newShopBizManufacturerDialogs.tsx:111 | Manufacturer / Shop Owner | text | Not marked | Max 300; control characters removed |
| Expected dispatch | c/shopbiz/newShopBizManufacturerDialogs.tsx:113 | Manufacturer / Shop Owner | text | Not marked | Max 300; control characters removed |
| Expected delivery | c/shopbiz/newShopBizManufacturerDialogs.tsx:114 | Manufacturer / Shop Owner | text | Not marked | Max 300; control characters removed |
| Terms | c/shopbiz/newShopBizManufacturerDialogs.tsx:116 | Manufacturer / Shop Owner | multiline text | Not marked | Max 2000; control characters removed |
| Notes for the shop owner (optional) | c/shopbiz/newShopBizManufacturerDialogs.tsx:117 | Manufacturer / Shop Owner | multiline text | No | Max 2000; control characters removed |
| Type a message | c/shopbiz/newShopBizUi.tsx:128 | Manufacturer / Shop Owner | multiline text | Not marked | Max 4000; control characters removed |
| Owner name * | c/shopowner/newShopOwnerRegistration.tsx:103 | Shop Owner | text | Yes | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Mobile number * | c/shopowner/newShopOwnerRegistration.tsx:104 | Shop Owner | phone | Yes | Digits, +, space, -, ( ) only; max 16. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Email * | c/shopowner/newShopOwnerRegistration.tsx:105 | Shop Owner | email | Yes | Max 254. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| At least 8 characters | c/shopowner/newShopOwnerRegistration.tsx:109 | Shop Owner | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Confirm password * | c/shopowner/newShopOwnerRegistration.tsx:114 | Shop Owner | password | Yes | No length cut; new passwords 8 to 72 bytes. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Alternate contact (optional) | c/shopowner/newShopOwnerRegistration.tsx:115 | Shop Owner | text | No | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Shop name * | c/shopowner/newShopOwnerRegistration.tsx:117 | Shop Owner | text | Yes | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Shop number / ID * | c/shopowner/newShopOwnerRegistration.tsx:118 | Shop Owner | text | Yes | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Shop address * | c/shopowner/newShopOwnerRegistration.tsx:130 | Shop Owner | text | Yes | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| City * | c/shopowner/newShopOwnerRegistration.tsx:131 | Shop Owner | text | Yes | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| State | c/shopowner/newShopOwnerRegistration.tsx:132 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| PIN code * | c/shopowner/newShopOwnerRegistration.tsx:133 | Shop Owner | text | Yes | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| Shop location / landmark | c/shopowner/newShopOwnerRegistration.tsx:134 | Shop Owner | text | Not marked | Max 300; control characters removed. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
| ph | c/shopowner/newShopOwnerRegistration.tsx:155 | Shop Owner | password | Not marked | No length cut; new passwords 8 to 72 bytes. Form: Shared rules: name, email, mobile, password, address, PIN; server RPC checks |
