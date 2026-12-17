import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'display',
            'page-title',
            'screen-heading',
            'section-title',
            'card-title',
            'body',
            'secondary',
            'caption',
            'form-label',
            'label',
            'button',
            'button-compact',
            'tab',
            'tab-active',
            'financial-large',
            'financial-medium',
            'financial-small',
          ],
        },
      ],
      'border-w': [{ border: ['hairline', 'medium', 'strong'] }],
      'border-w-b': [{ 'border-b': ['tab'] }],
      rounded: [
        {
          rounded: [
            'card',
            'input',
            'button',
            'button-compact',
            'sheet',
            'dialog',
            'auth-rule',
          ],
        },
      ],
      opacity: [{ opacity: ['disabled', 'pressed'] }],
      shadow: [{ shadow: ['glow'] }],
      'max-w': [{ 'max-w': ['dialog', 'sheet-web', 'content', 'auth-subtitle'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
