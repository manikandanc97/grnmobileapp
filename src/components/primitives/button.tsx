import { TextClassContext } from '@/components/primitives/text';
import { cn } from '@/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';
import { Platform, Pressable } from 'react-native';

const buttonVariants = cva(
  cn(
    'group shrink-0 flex-row items-center justify-center gap-btn-icon-gap rounded-button shadow-none',
    Platform.select({
      web: 'focus-visible:ring-primary/30 whitespace-nowrap outline-none transition-all focus-visible:ring-2 disabled:pointer-events-none',
    })
  ),
  {
    variants: {
      variant: {
        default: cn(
          'bg-primary active:bg-primary-pressed shadow-sm',
          Platform.select({ web: 'hover:bg-primary-pressed' })
        ),
        destructive: cn(
          'bg-error active:opacity-pressed shadow-sm',
          Platform.select({ web: 'hover:opacity-pressed' })
        ),
        outline: cn(
          'border-border bg-surface active:bg-surface-muted border shadow-sm',
          Platform.select({ web: 'hover:bg-surface-muted' })
        ),
        secondary: cn(
          'bg-surface-muted active:bg-selected shadow-sm',
          Platform.select({ web: 'hover:bg-selected' })
        ),
        ghost: cn(
          'active:bg-surface-muted',
          Platform.select({ web: 'hover:bg-surface-muted' })
        ),
        link: '',
      },
      size: {
        default: 'h-btn-height px-btn-px',
        sm: 'h-btn-compact-height gap-btn-compact-icon-gap rounded-button-compact px-btn-compact-px',
        lg: 'h-btn-height rounded-button px-lg',
        icon: 'h-btn-height w-btn-height',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

const buttonTextVariants = cva(
  cn(
    'text-foreground text-button',
    Platform.select({ web: 'pointer-events-none transition-colors' })
  ),
  {
    variants: {
      variant: {
        default: 'text-on-primary',
        destructive: 'text-on-primary',
        outline: 'text-foreground',
        secondary: 'text-foreground',
        ghost: 'text-foreground',
        link: cn(
          'text-primary group-active:underline',
          Platform.select({ web: 'underline-offset-4 hover:underline group-hover:underline' })
        ),
      },
      size: {
        default: '',
        sm: 'text-button-compact',
        lg: '',
        icon: '',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

type ButtonProps = React.ComponentProps<typeof Pressable> &
  React.RefAttributes<typeof Pressable> &
  VariantProps<typeof buttonVariants>;

function Button({ className, variant, size, ...props }: ButtonProps) {
  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
      <Pressable
        className={cn(props.disabled && 'opacity-disabled', buttonVariants({ variant, size }), className)}
        role="button"
        {...props}
      />
    </TextClassContext.Provider>
  );
}

export { Button, buttonTextVariants, buttonVariants };
export type { ButtonProps };
