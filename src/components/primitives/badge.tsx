import { TextClassContext } from '@/components/primitives/text';
import { cn } from '@/lib/utils';
import { Slot } from '@rn-primitives/slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Platform, View } from 'react-native';

const badgeVariants = cva(
  cn(
    'border-border group shrink-0 flex-row items-center justify-center gap-xs overflow-hidden rounded-full border px-sm py-xs',
    Platform.select({
      web: 'focus-visible:ring-primary/30 w-fit whitespace-nowrap transition-colors focus-visible:ring-2',
    })
  ),
  {
    variants: {
      variant: {
        default: 'bg-primary border-transparent',
        secondary: 'bg-surface-muted border-transparent',
        destructive: 'bg-error border-transparent',
        outline: 'border-border bg-transparent',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

const badgeTextVariants = cva('text-label', {
  variants: {
    variant: {
      default: 'text-on-primary',
      secondary: 'text-foreground',
      destructive: 'text-on-primary',
      outline: 'text-foreground',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

type BadgeProps = React.ComponentProps<typeof View> &
  React.RefAttributes<View> & {
    asChild?: boolean;
  } & VariantProps<typeof badgeVariants>;

function Badge({ className, variant, asChild, ...props }: BadgeProps) {
  const Component = asChild ? Slot : View;
  return (
    <TextClassContext.Provider value={badgeTextVariants({ variant })}>
      <Component className={cn(badgeVariants({ variant }), className)} {...props} />
    </TextClassContext.Provider>
  );
}

export { Badge, badgeTextVariants, badgeVariants };
export type { BadgeProps };
