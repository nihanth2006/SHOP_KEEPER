import { z } from 'zod';
import * as rules from '@/services/newValidationRules';

/** A trimmed text field checked by one of the shared rules. */
const checked = (check: (value: string) => string | null) =>
  z
    .string()
    .transform(rules.cleanText)
    .superRefine((value, ctx) => {
      const message = check(value);
      if (message) ctx.addIssue({ code: 'custom', message });
    });
const upper = (check: (value: string) => string | null) => checked(check).transform((v) => v.toUpperCase());
const name = (label: string) => checked((v) => rules.validateName(v, label));
const text = (label: string, max: number, required = false, min = 1) =>
  checked((v) => rules.validateText(v, { label, required, min, max }));
const email = () => checked((v) => rules.validateEmail(v));
const mobile = () => checked((v) => rules.validateMobile(v));
const newPassword = () =>
  z.string().superRefine((value, ctx) => {
    const message = rules.validateNewPassword(value);
    if (message) ctx.addIssue({ code: 'custom', message });
  });
const accountNumber = () => checked((v) => (/^\d{9,18}$/.test(v) ? null : 'Account number must be 9 to 18 digits'));

export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const inviteVerificationAdminSchema = z.object({
  fullName: name('Administrator full name'),
  email: email(),
});

export type InviteVerificationAdminValues = z.infer<typeof inviteVerificationAdminSchema>;

export const CUSTOMER_GENDER_OPTIONS = ['Male', 'Female'] as const;
export type CustomerGender = (typeof CUSTOMER_GENDER_OPTIONS)[number];

export const customerRegisterSchema = z.object({
  fullName: name('Full name'),
  gender: z
    .string()
    .refine(
      (v): v is CustomerGender => (CUSTOMER_GENDER_OPTIONS as readonly string[]).includes(v),
      'Please select your gender'
    ),
  mobile: mobile(),
  email: email(),
  password: newPassword(),
});

export const supplierRegisterSchema = z
  .object({
    orgName: name('Organization name'),
    supplierType: z.string().trim().min(2, 'Select a supplier type'),
    contactPerson: name('Contact person name'),
    email: email(),
    mobile: mobile(),
    aadhaarNumber: z
      .string()
      .trim()
      .regex(/^\d{12}$/, 'Enter a valid 12-digit Aadhaar number'),
    aadhaarConsent: z.boolean().refine((v) => v === true, {
      message: 'Please verify and confirm your Aadhaar details',
    }),
    accountHolderName: name('Account holder name'),
    bankName: text('Bank name', 120, true, 2),
    accountNumber: accountNumber(),
    confirmAccountNumber: z.string().trim(),
    ifscCode: upper((v) => rules.validateIfsc(v)),
    branchName: text('Branch name', 120, true, 2),
    password: newPassword(),
  })
  .refine((v) => v.accountNumber === v.confirmAccountNumber, {
    path: ['confirmAccountNumber'],
    message: 'Bank account numbers do not match',
  });

export type SupplierRegisterFormValues = z.infer<typeof supplierRegisterSchema>;

export const businessRegisterSchema = z.object({
  orgName: z.string().min(2, 'Organization or business name is required'),
  contactPerson: z.string().min(2, 'Contact person name is required'),
  mobile: z.string().min(10, 'Enter a 10-digit mobile number'),
  email: z.string().email('Enter a valid email address'),
  fssaiNumber: z.string().trim().optional().default(''),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const quotationOfferSchema = z.object({
  offeredQty: z.coerce.number().min(1, 'Quantity is required'),
  unitPrice: z.coerce.number().min(1, 'Unit price is required'),
  deliveryCharge: z.coerce.number().min(0, 'Delivery charge must be 0 or more'),
  paymentTerms: z.string().min(3, 'Payment terms required'),
  notes: z.string().optional(),
});

export type QuotationOfferValues = z.infer<typeof quotationOfferSchema>;

export const createBatchSchema = z.object({
  productName: z.string().min(2, 'Product name is required'),
  recipeVersion: z.string().min(2, 'Recipe version is required'),
  targetKg: z.coerce.number().min(5, 'Target batch must be at least 5 kg'),
  operator: z.string().min(2, 'Operator name is required'),
});

export type CreateBatchValues = z.infer<typeof createBatchSchema>;

export const batchStep1Schema = z.object({
  productId: z.string().min(1, 'Select a pickle product'),
  recipeId: z.string().min(1, 'Select a recipe'),
  recipeVersion: z.string().min(2, 'Recipe version is required'),
  targetKg: z.coerce.number().min(5, 'Target batch yield must be at least 5 kg').max(10000, 'Target yield cannot exceed 10,000 kg'),
  batchType: z.enum(['Regular', 'Trial', 'Rework']),
  productionLocation: z.string().trim().min(2, 'Production location is required'),
  plannedStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter planned start date as YYYY-MM-DD'),
  expectedCompletionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter expected completion date as YYYY-MM-DD'),
});

export const batchStep4TeamSchema = z.object({
  supervisor: z.string().min(2, 'Assign a production supervisor'),
  leadOperator: z.string().min(2, 'Assign a lead operator'),
  qualityInspector: z.string().min(2, 'Assign a quality inspector'),
  productionShift: z.string().min(2, 'Select a production shift'),
  productionUnit: z.string().min(2, 'Select a production unit'),
  mixingVesselId: z.string().min(2, 'Select a mixing vessel or equipment ID'),
});

export const batchStep5PackagingSchema = z.object({
  packagingType: z.string().min(2, 'Select a packaging type'),
  jarMaterial: z.string().min(2, 'Enter jar material'),
  jarSize: z.string().min(2, 'Select jar size'),
  plannedJars: z.coerce.number().int().min(1, 'Planned jar count must be at least 1'),
  packagingMaterialLot: z.string().min(2, 'Enter packaging material lot'),
  labelVersion: z.string().min(2, 'Enter label version'),
  batchCode: z.string().min(2, 'Batch code is required'),
  storageInstructions: z.string().min(4, 'Enter storage instructions'),
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter packaging planned date as YYYY-MM-DD'),
});

export const curingExtensionSchema = z.object({
  extraDays: z.coerce.number().int().min(1, 'Extension must be at least 1 day').max(90, 'Extension cannot exceed 90 days'),
  reason: z.string().trim().min(5, 'Enter an explicit reason for extending curing'),
});

export const materialReturnSchema = z.object({
  returnedQty: z.coerce.number().positive('Returned quantity must be greater than 0'),
  reason: z.string().trim().min(4, 'Enter a reason for returning unused material'),
});

export const qcCheckEvaluationSchema = z.object({
  status: z.enum(['Pending', 'Pass', 'Fail', 'Warning']),
  actualResult: z.string().trim().min(1, 'Enter observed measurement or result'),
  notes: z.string().trim().optional().default(''),
  correctiveAction: z.string().trim().optional().default(''),
  reinspectionResult: z.string().trim().optional().default(''),
});

export const packagingLineSchema = z.object({
  jarSize: z.string().trim().min(2, 'Select jar size'),
  jarsFilled: z.coerce.number().int().min(1, 'Filled jars must be at least 1'),
  acceptedJars: z.coerce.number().int().min(0, 'Accepted jars cannot be negative'),
  rejectedJars: z.coerce.number().int().min(0, 'Rejected jars cannot be negative'),
  packagingWastageKg: z.coerce.number().min(0, 'Packaging wastage cannot be negative'),
  materialLot: z.string().trim().min(2, 'Enter packaging material lot'),
  labelVersion: z.string().trim().min(2, 'Enter label version'),
  batchCode: z.string().trim().min(2, 'Enter batch code'),
});

export const reconciliationSchema = z.object({
  preparedKg: z.coerce.number().min(0),
  finishedKg: z.coerce.number().min(0),
  samplesKg: z.coerce.number().min(0),
  processWastageKg: z.coerce.number().min(0),
  packagingLossKg: z.coerce.number().min(0),
  rejectedKg: z.coerce.number().min(0),
  varianceExplanation: z.string().trim().optional().default(''),
});

export const batchReleaseSchema = z.object({
  decision: z.enum(['Approve & Release', 'Reject Batch', 'Place on Hold']),
  reason: z.string().trim().min(5, 'Enter a formal release/hold/rejection reason'),
});

export const supportTicketSchema = z.object({
  orderId: z.string().min(3, 'Select an order'),
  productName: z.string().min(2, 'Select a product'),
  category: z.string().min(2, 'Select a category'),
  batchRef: z.string().optional(),
  description: z.string().min(8, 'Please describe the issue in at least 8 characters'),
});

export type SupportTicketValues = z.infer<typeof supportTicketSchema>;

export const PICKLE_TYPE_OPTIONS = [
  'Fruit Pickles',
  'Vegetable Pickles',
  'Mango Pickles',
  'Lemon Pickles',
  'Chilli Pickles',
  'Gongura Pickles',
  'Non-Veg Pickles',
  'Special Pickles',
] as const;

export const PACKAGING_TYPE_OPTIONS = [
  'Glass Jars',
  'PET Jars',
  'Pouches',
  'Bulk Packs',
] as const;

export const PRODUCTION_CAPACITY_OPTIONS = [
  'Up to 500 kg/month',
  '500–2,000 kg/month',
  '2,000–5,000 kg/month',
  '5,000+ kg/month',
] as const;

export const BUSINESS_TYPE_OPTIONS = [
  'Individual',
  'Sole Proprietorship',
  'Partnership',
  'LLP',
  'Private Limited Company',
  'Other',
] as const;

export const manufacturerAccountSchema = z
  .object({
    fullName: name('Full name'),
    businessEmail: email(),
    mobileNumber: mobile(),
    password: newPassword(),
    confirmPassword: z.string().min(8, 'Please confirm your password'),
    termsAccepted: z.boolean().refine((v) => v === true, {
      message: 'Please accept the Terms and Conditions to continue',
    }),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const manufacturerBusinessSchema = z.object({
  companyName: name('Company / Manufacturer name'),
  businessType: z.enum(BUSINESS_TYPE_OPTIONS),
  businessRegNumber: text('Business registration number', 120),
  gstin: upper((v) => rules.validateGstin(v, false)),
  panNumber: upper((v) => rules.validatePan(v)),
  yearOfEstablishment: z.coerce
    .number()
    .int()
    .min(1900, 'Enter a valid year')
    .max(new Date().getFullYear(), 'Year cannot be in the future'),
  businessAddress: text('Registered business address', 500, true, 5),
  state: text('State', 120, true, 2),
  district: text('District', 120, true, 2),
  city: text('City', 120, true, 2),
  pinCode: checked((v) => rules.validatePin(v)),
  manufacturingUnitAddress: text('Manufacturing unit address', 500, true, 5),
  contactPersonName: name('Contact person name'),
  designation: text('Designation', 120, true, 2),
  alternateMobile: checked((v) => rules.validateMobile(v, false)),
});

export const manufacturerBankSchema = z
  .object({
    accountHolderName: name('Account holder name'),
    bankName: text('Bank name', 120, true, 2),
    accountNumber: accountNumber(),
    confirmAccountNumber: z.string().trim(),
    ifscCode: upper((v) => rules.validateIfsc(v)),
    branchName: text('Branch name', 120, true, 2),
  })
  .refine((v) => v.accountNumber === v.confirmAccountNumber, {
    path: ['confirmAccountNumber'],
    message: 'Account numbers do not match',
  });

export const manufacturerManufacturingSchema = z.object({
  pickleTypes: z.array(z.string()).min(1, 'Select at least one pickle category manufactured'),
  productionCapacity: text('Production capacity', 500, true, 2),
  fssaiNumber: checked((v) => rules.validateFssai(v)),
  fssaiExpiryDate: checked((v) => {
    const invalid = rules.validateDate(v, 'FSSAI expiry date');
    if (invalid) return invalid;
    const today = new Date();
    const startOfToday = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    return (rules.parseIsoDate(v) as number) < startOfToday ? 'This FSSAI licence has expired.' : null;
  }),
  packagingTypes: z.array(z.string()).min(1, 'Select at least one packaging type'),
  shelfLifeStandards: text('Shelf life standards', 2000),
  rawMaterialSources: text('Raw material sources', 2000),
  hygieneCertifications: text('Hygiene certifications', 2000),
});

export const manufacturerProductSchema = z.object({
  name: z.string().trim().min(2, 'Pickle product name is required'),
  category: z.string().trim().min(2, 'Select a category'),
  packagingSizesText: z.string().trim().min(2, 'Enter packaging sizes (e.g. 250 g, 500 g)'),
  shelfLife: z.string().trim().min(2, 'Enter shelf life (e.g. 12 months)'),
  sellingPrice: z.coerce.number().int().min(1, 'Selling price must be greater than 0'),
  imageUrl: z.string().trim().optional().default(''),
});

export const shopOwnerRegisterSchema = z
  .object({
    shopName: z.string().trim().min(2, 'Shop name is required'),
    ownerName: z.string().trim().min(2, 'Shop owner name is required'),
    mobile: z.string().trim().regex(/^(?:\+91[\s-]?)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
    email: z.string().trim().email('Enter a valid email address'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    confirmPassword: z.string().min(6, 'Confirm password is required'),
    shopType: z.string().trim().min(2, 'Shop type is required'),
    address: z.string().trim().min(5, 'Shop address is required'),
    city: z.string().trim().min(2, 'City is required'),
    state: z.string().trim().min(2, 'State is required'),
    pinCode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export type ShopOwnerRegisterFormValues = z.infer<typeof shopOwnerRegisterSchema>;


