import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areSalaryWeekConfigsEqual,
  getWeeklySalarySettingsState,
  normalizeCollapsedText,
  normalizeFormText,
  normalizeNumericInput,
  normalizeStringRecord,
} from '../src/lib/formDirtyState.ts';

test('normalizeFormText and normalizeCollapsedText normalize whitespace', () => {
  assert.equal(normalizeFormText('  Site Alpha  '), 'Site Alpha');
  assert.equal(normalizeFormText(null), '');
  assert.equal(normalizeCollapsedText('  John   Doe  '), 'John Doe');
});

test('normalizeNumericInput normalizes equivalent numeric representations', () => {
  assert.equal(normalizeNumericInput('500'), '500');
  assert.equal(normalizeNumericInput('0500'), '500');
  assert.equal(normalizeNumericInput('500.0'), '500');
  assert.equal(normalizeNumericInput(' 500.00 '), '500');
  assert.equal(normalizeNumericInput('12.50'), '12.5');
  assert.equal(normalizeNumericInput('-0'), '0');
  assert.equal(normalizeNumericInput(''), '');
  assert.equal(normalizeNumericInput(null), '');
  assert.equal(normalizeNumericInput('.'), '.');
});

test('normalizeStringRecord sorts keys and normalizes numeric values', () => {
  const a = normalizeStringRecord({ mason: '0800.0', helper: ' 500 ', empty: '' });
  const b = normalizeStringRecord({ helper: '500.00', mason: '800' });
  assert.deepEqual(a, b);
});

test('Weekly Salary Settings: disabled when unchanged, enabled on change, disabled on revert', () => {
  const unchanged = getWeeklySalarySettingsState({
    initialPreset: 'monday_saturday',
    initialStartWeekday: 1,
    initialEndWeekday: 6,
    preset: 'monday_saturday',
    startWeekday: 1,
    endWeekday: 6,
  });
  assert.equal(unchanged.hasChanges, false);
  assert.equal(unchanged.isValid, true);
  assert.equal(unchanged.isSubmitDisabled, true);

  const modifiedPreset = getWeeklySalarySettingsState({
    initialPreset: 'monday_saturday',
    initialStartWeekday: 1,
    initialEndWeekday: 6,
    preset: 'sunday_saturday',
    startWeekday: 0,
    endWeekday: 6,
  });
  assert.equal(modifiedPreset.hasChanges, true);
  assert.equal(modifiedPreset.isSubmitDisabled, false);

  const revertedPreset = getWeeklySalarySettingsState({
    initialPreset: 'monday_saturday',
    initialStartWeekday: 1,
    initialEndWeekday: 6,
    preset: 'monday_saturday',
    startWeekday: 1,
    endWeekday: 6,
  });
  assert.equal(revertedPreset.hasChanges, false);
  assert.equal(revertedPreset.isSubmitDisabled, true);
});

test('Weekly Salary Settings: custom weekday comparison, revert, invalid, and saving states', () => {
  const customUnchanged = getWeeklySalarySettingsState({
    initialPreset: 'custom',
    initialStartWeekday: 2,
    initialEndWeekday: 6,
    preset: 'custom',
    startWeekday: 2,
    endWeekday: 6,
  });
  assert.equal(customUnchanged.hasChanges, false);
  assert.equal(customUnchanged.isSubmitDisabled, true);

  const customChanged = getWeeklySalarySettingsState({
    initialPreset: 'custom',
    initialStartWeekday: 2,
    initialEndWeekday: 6,
    preset: 'custom',
    startWeekday: 3,
    endWeekday: 6,
  });
  assert.equal(customChanged.hasChanges, true);
  assert.equal(customChanged.isSubmitDisabled, false);

  const customSaving = getWeeklySalarySettingsState({
    initialPreset: 'custom',
    initialStartWeekday: 2,
    initialEndWeekday: 6,
    preset: 'custom',
    startWeekday: 3,
    endWeekday: 6,
    saving: true,
  });
  assert.equal(customSaving.hasChanges, true);
  assert.equal(customSaving.isSubmitDisabled, true);

  const customInvalid = getWeeklySalarySettingsState({
    initialPreset: 'custom',
    initialStartWeekday: 2,
    initialEndWeekday: 6,
    preset: 'custom',
    startWeekday: 9,
    endWeekday: 6,
  });
  assert.equal(customInvalid.isValid, false);
  assert.equal(customInvalid.hasChanges, false);
  assert.equal(customInvalid.isSubmitDisabled, true);

  assert.equal(
    areSalaryWeekConfigsEqual(
      { weekPreset: 'date_based', startWeekday: 2, endWeekday: 5 },
      { weekPreset: 'date_based', startWeekday: 0, endWeekday: 6 },
    ),
    true,
  );
});
