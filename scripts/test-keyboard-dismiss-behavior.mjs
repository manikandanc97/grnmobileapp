import assert from 'node:assert/strict';
import test from 'node:test';
import { createInputFocusManager } from '../src/lib/inputFocusManager.ts';
import { shouldCaptureBodyDrag, shouldCaptureHeaderDrag } from '../src/components/ui/bottomSheet/bottomSheetGestures.ts';

test('shouldCaptureBodyDrag does not capture when an input is focused or content is scrolled', () => {
  // Normal scroll / drag when input is focused must NOT trigger sheet swipe-to-dismiss
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 0,
      dy: 30,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 0,
      isInputFocused: true,
    }),
    false,
  );

  // Scrolled content must NOT trigger sheet swipe-to-dismiss
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 0,
      dy: 30,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 25,
      isInputFocused: false,
    }),
    false,
  );

  // Intentional downward drag from top when no input is focused DOES capture
  assert.equal(
    shouldCaptureBodyDrag({
      dx: 0,
      dy: 30,
      activeTouches: 1,
      dismissible: true,
      isClosing: false,
      scrollOffsetY: 0,
      isInputFocused: false,
    }),
    true,
  );
});

test('shouldCaptureHeaderDrag captures intentional downward drag on sheet header', () => {
  assert.equal(shouldCaptureHeaderDrag(0, 20, 1, true, false), true);
  assert.equal(shouldCaptureHeaderDrag(20, 5, 1, true, false), false);
  assert.equal(shouldCaptureHeaderDrag(0, 20, 1, false, false), false);
});

test('createInputFocusManager blurs active input and dismisses keyboard on explicit dismiss', () => {
  let blurred = false;
  let keyboardDismissed = false;
  const manager = createInputFocusManager({
    platformOS: 'android',
    keyboard: {
      addListener: () => ({ remove: () => {} }),
      dismiss: () => {
        keyboardDismissed = true;
      },
    },
    textInputState: { currentlyFocusedInput: () => null },
  });

  manager.registerActiveInput('field-1', {
    blur: () => {
      blurred = true;
    },
  });
  assert.equal(manager.isAnyInputFocused(), true);

  const hadFocus = manager.dismissActiveInput();
  assert.equal(hadFocus, true);
  assert.equal(blurred, true);
  assert.equal(keyboardDismissed, true);
  assert.equal(manager.isAnyInputFocused(), false);
  manager.destroy();
});
