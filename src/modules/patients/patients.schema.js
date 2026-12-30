const { z } = require('zod');

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

function isValidPastOrTodayDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return false;
  }
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return date.getTime() <= todayUtc;
}

const dateOfBirthSchema = z
  .string()
  .trim()
  .refine(isValidPastOrTodayDate, {
    message: 'dateOfBirth must be a valid YYYY-MM-DD date not in the future.',
  })
  .nullable();

const bloodGroupSchema = z
  .enum(BLOOD_GROUPS, {
    errorMap: () => ({
      message: `bloodGroup must be one of: ${BLOOD_GROUPS.join(', ')}.`,
    }),
  })
  .nullable();

const allergiesSchema = z.string().trim().max(2000, 'allergies must be at most 2000 characters.').nullable();

const replacePatientProfileSchema = z.object({
  dateOfBirth: dateOfBirthSchema.optional().default(null),
  bloodGroup: bloodGroupSchema.optional().default(null),
  allergies: allergiesSchema.optional().default(null),
});

const patchPatientProfileSchema = z
  .object({
    dateOfBirth: dateOfBirthSchema.optional(),
    bloodGroup: bloodGroupSchema.optional(),
    allergies: allergiesSchema.optional(),
  })
  .refine(
    (data) =>
      data.dateOfBirth !== undefined ||
      data.bloodGroup !== undefined ||
      data.allergies !== undefined,
    { message: 'Provide at least one field to update: dateOfBirth, bloodGroup, or allergies.' }
  );

const patientIdParamSchema = z.object({
  patientId: z.coerce.number().int().positive('patientId must be a positive integer.'),
});

module.exports = {
  BLOOD_GROUPS,
  replacePatientProfileSchema,
  patchPatientProfileSchema,
  patientIdParamSchema,
};
