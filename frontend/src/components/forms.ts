import { z } from 'zod';

// Shared client-side schemas (the API re-validates everything server-side).
export const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });
export const registerSchema = z.object({
  fullName: z.string().min(2, 'Enter your full name'),
  email: z.string().email('Enter a valid email'),
  phone: z.string().max(20).optional(),
  password: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/[0-9]/, 'Include a number'),
  role: z.enum(['prospect', 'owner']),
});
export const applicationSchema = z.object({
  monthlyIncome: z.coerce.number().min(0, 'Must be positive'),
  occupantsCount: z.coerce.number().int().min(1, 'At least 1').max(20),
  moveInDate: z.string().min(1, 'Choose a move-in date'),
  leaseMonths: z.coerce.number().int().min(1).max(60),
  message: z.string().max(2000).optional(),
});
export const propertySchema = z.object({
  name: z.string().min(3, 'Name is too short'),
  propertyType: z.enum(['apartment', 'house', 'villa', 'studio', 'commercial']),
  address: z.string().min(3, 'Address is required'),
  city: z.string().min(2, 'City is required'),
  state: z.string().min(2, 'State is required'),
  imageUrl: z.string().url('Must be a URL').optional().or(z.literal('')),
  purchasePrice: z.coerce.number().min(0).optional(),
  annualOperatingCost: z.coerce.number().min(0).optional(),
  description: z.string().max(4000).optional(),
});
export const unitSchema = z.object({
  unitNumber: z.string().min(1, 'Required'),
  bedrooms: z.coerce.number().int().min(0).max(20),
  bathrooms: z.coerce.number().int().min(0).max(20),
  areaSqft: z.coerce.number().int().positive('Must be > 0'),
  monthlyRent: z.coerce.number().positive('Rent must be > 0'),
  securityDeposit: z.coerce.number().min(0),
});
export const maintenanceSchema = z.object({
  title: z.string().min(4, 'At least 4 characters'),
  description: z.string().min(10, 'Describe the issue (10+ characters)'),
  category: z.enum(['plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'pest', 'cleaning', 'general']),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  propertyId: z.string().optional(),
});
export const paymentSchema = (max: number) => z.object({
  amount: z.coerce.number().positive('Amount must be positive').max(max, `Cannot exceed outstanding ₹${max}`),
  method: z.enum(['upi', 'card', 'bank_transfer', 'cash']),
});
