import React from "react";
import { type TextProps, type TextStyle } from 'react-native';
import { useCountTo } from "@/hooks/useCountTo";
import { formatIlsNumber } from "@/lib/formatIls";
import { AppText as Text } from '@/components/AppText';

type IlsAmountProps = TextProps & {
  value: number;
  currencyStyle?: TextStyle;
  /** Counts from the old amount to the new one when it changes. For balances
   *  the user just moved — not for a figure that merely arrived from a fetch. */
  animate?: boolean;
  /** Counts up from zero on first render instead. For a celebration figure,
   *  where the amount arriving is the point. */
  countFromZero?: boolean;
  /** Overrides the count-up length. Recap hero numbers take their time. */
  countDurationMs?: number;
};

/** Unbreakable LTR amount with the shekel sign on the visual left. */
export function IlsAmount({ value, style, currencyStyle, animate = false, countFromZero = false, countDurationMs, ...props }: IlsAmountProps) {
  const shown = useCountTo(value, animate, countFromZero, countDurationMs);
  return (
    <Text {...props} maxFontSizeMultiplier={1.5} style={[{ writingDirection: "ltr" }, style]}>
      <Text style={currencyStyle}>₪</Text>{"\u00A0"}{formatIlsNumber(shown)}
    </Text>
  );
}
