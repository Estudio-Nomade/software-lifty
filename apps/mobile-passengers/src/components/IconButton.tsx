import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import { theme } from '../theme';

type IconName = keyof typeof Ionicons.glyphMap;

export type IconButtonVariant = 'surface' | 'primary' | 'ghost' | 'danger';

interface IconButtonProps {
  icon: IconName;
  onPress?: () => void;
  accessibilityLabel: string;
  variant?: IconButtonVariant;
  size?: number;
  iconSize?: number;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'surface',
  size = theme.dimensions.iconButton,
  iconSize = 20,
  disabled,
  loading,
  style,
}: IconButtonProps) {
  const isDisabled = disabled || loading;
  const colors = variantColors[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      style={({ pressed }) => [
        styles.base,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.bg,
          borderColor: colors.border,
        },
        variant === 'surface' && theme.elevation.float,
        isDisabled && styles.disabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.icon} size="small" />
      ) : (
        <Ionicons name={icon} size={iconSize} color={colors.icon} />
      )}
    </Pressable>
  );
}

const variantColors: Record<IconButtonVariant, { bg: string; icon: string; border: string }> = {
  surface: {
    bg: theme.colors.surface,
    icon: theme.colors.deepBlue,
    border: theme.colors.border,
  },
  primary: {
    bg: theme.colors.primary,
    icon: theme.colors.white,
    border: 'transparent',
  },
  ghost: {
    bg: 'transparent',
    icon: theme.colors.deepBlue,
    border: 'transparent',
  },
  danger: {
    bg: theme.colors.surface,
    icon: theme.colors.dangerRed,
    border: theme.colors.border,
  },
};

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.88,
  },
});
