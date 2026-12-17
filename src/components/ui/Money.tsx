import React from 'react';
import { Text as PrimitiveText } from '@/components/primitives/text';
import { formatCurrency } from '@/lib/finance';
import { cn } from '@/lib/utils';

type PrimitiveTextProps = React.ComponentProps<typeof PrimitiveText>;

export interface MoneyProps extends PrimitiveTextProps {
  amount: number | null | undefined;
}

export function Money({ amount, className, style, ...props }: MoneyProps) {
  return (
    <PrimitiveText className={cn('tabular-nums', className)} style={style} {...props}>
      {formatCurrency(amount)}
    </PrimitiveText>
  );
}
