// Imported exercises use stable IDs. A variant can override the step for its equipment.
const fiveKilograms = [
  'me-split-9', 'me-split-15', 'me-split-23', 'me-split-31', 'me-split-35', 'me-split-40',
  'me-split-46', 'me-split-55', 'me-split-58', 'me-split-70', 'me-split-76', 'me-split-80',
  'me-split-83', 'me-split-92', 'me-split-94', 'me-split-104', 'me-split-123', 'me-split-143',
  'me-split-148', 'me-split-153', 'me-split-156', 'me-split-161-2', 'me-split-169', 'me-split-172',
  'me-split-175', 'me-split-178', 'me-split-182', 'me-split-188', 'me-split-191', 'me-split-198',
  'me-split-204', 'me-split-206', 'me-split-215', 'me-split-219', 'me-split-226', 'me-split-231',
  'me-split-236', 'me-split-245', 'me-split-256',
  'me-full-288', 'me-full-289', 'me-full-292', 'me-full-297', 'me-full-298', 'me-full-301',
  'me-full-302', 'me-full-308', 'me-full-309',
  'irishka-full-13', 'irishka-full-15-1', 'irishka-full-17', 'irishka-full-18-1', 'irishka-full-20',
  'irishka-full-21', 'irishka-full-24', 'irishka-full-28', 'irishka-full-30', 'irishka-full-31',
  'irishka-full-32'
];

const twoKilograms = [
  'me-split-26', 'me-split-49', 'me-split-86', 'me-split-89', 'me-split-98-2', 'me-split-113',
  'me-split-118', 'me-split-127', 'me-split-131', 'me-split-135', 'me-split-161-1', 'me-split-166',
  'me-split-191-3', 'me-split-198-3', 'me-split-222', 'me-split-226-1', 'me-split-234',
  'me-full-290', 'me-full-291',
  'irishka-full-14', 'irishka-full-16', 'irishka-full-18-2', 'irishka-full-22', 'irishka-full-23',
  'irishka-full-25'
];

// Some older Full body entries combined different equipment under the same ID.
const manualTarget = [
  'me-full-293', 'me-full-296', 'me-full-299', 'me-full-300',
  'me-full-305', 'me-full-306', 'me-full-307', 'me-full-310'
];

const weightSteps = new Map([
  ...fiveKilograms.map(id => [id, 5]),
  ...twoKilograms.map(id => [id, 2]),
  ...manualTarget.map(id => [id, 0]),
  ['me-split-211', -5],
  ['irishka-full-15-2', -5]
]);

export function weightStep(variantId, working) {
  const exerciseId = variantId.slice(0, variantId.lastIndexOf('-'));
  return weightSteps.get(variantId) ?? weightSteps.get(exerciseId) ?? (working > 0 ? 2.5 : 0);
}
