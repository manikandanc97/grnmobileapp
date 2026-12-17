import { cn } from '@/lib/utils';
import { type ComponentRef } from 'react';
import { Platform, TextInput } from 'react-native';

function Input({
  className,
  ...props
}: React.ComponentProps<typeof TextInput> & React.RefAttributes<ComponentRef<typeof TextInput>>) {
  return (
    <TextInput
      className={cn(
        'border-border bg-surface text-foreground flex h-input-height w-full min-w-0 flex-row items-center rounded-input border px-input-px text-body shadow-sm',
        props.editable === false &&
          cn(
            'opacity-disabled',
            Platform.select({ web: 'disabled:pointer-events-none disabled:cursor-not-allowed' })
          ),
        Platform.select({
          web: 'placeholder:text-muted selection:bg-primary selection:text-on-primary outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20',
          native: 'placeholder:text-muted',
        }),
        className
      )}
      {...props}
    />
  );
}

export { Input };
