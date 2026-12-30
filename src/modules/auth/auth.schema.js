const { z } = require('zod');

const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(120),
    email: z.string().trim().toLowerCase().email('Please provide a valid email address.').max(255),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    role: z.enum(['PATIENT', 'DOCTOR']),
    specialization: z.string().trim().min(2).max(120).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'DOCTOR' && !data.specialization) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['specialization'],
        message: 'Specialization is required when registering as a DOCTOR.',
      });
    }
  });

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please provide a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

module.exports = { registerSchema, loginSchema };
