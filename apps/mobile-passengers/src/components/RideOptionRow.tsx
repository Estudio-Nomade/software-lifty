import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { theme } from '../theme';

export type RideOptionIcon =
  | { set: 'ion'; name: keyof typeof Ionicons.glyphMap }
  | { set: 'mci'; name: keyof typeof MaterialCommunityIcons.glyphMap };

export interface RideOptionRowProps {
  title: string;
  subtitle?: string;
  capacityLabel?: string;
  etaLabel?: string;
  priceLabel: string;
  selected?: boolean;
  onPress?: () => void;
  icon: RideOptionIcon;
  accessibilityLabel?: string;
}

/** Selectable vehicle / fare row — accent border when selected (no heavy fill). */
export function RideOptionRow({
  title,
  subtitle,
  capacityLabel,
  etaLabel,
  priceLabel,
  selected = false,
  onPress,
  icon,
  accessibilityLabel,
}: RideOptionRowProps) {
  return (
    <TouchableOpacity
      style={[styles.row, selected && styles.rowSelected]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? `${title}, ${priceLabel}`}
    >
      <View style={[styles.iconWell, selected && styles.iconWellSelected]}>
        {icon.set === 'mci' ? (
          <MaterialCommunityIcons
            name={icon.name}
            size={26}
            color={selected ? theme.colors.primary : theme.colors.deepBlue}
          />
        ) : (
          <Ionicons
            name={icon.name}
            size={26}
            color={selected ? theme.colors.primary : theme.colors.deepBlue}
          />
        )}
      </View>

      <View style={styles.info}>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.metaRow}>
          {etaLabel ? (
            <View style={styles.metaItem}>
              <Ionicons name="time-outline" size={12} color={theme.colors.mediumGray} />
              <Text style={styles.meta}>{etaLabel}</Text>
            </View>
          ) : null}
          {capacityLabel ? <Text style={styles.meta}>{capacityLabel}</Text> : null}
          {subtitle ? <Text style={styles.meta}>{subtitle}</Text> : null}
        </View>
      </View>

      <Text style={[styles.price, selected && styles.priceSelected]}>{priceLabel}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
  },
  rowSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryLight,
  },
  iconWell: {
    width: 48,
    height: 48,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surfaceMuted,
  },
  iconWellSelected: {
    backgroundColor: theme.colors.white,
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    fontSize: theme.fontSize.md,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  meta: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
  },
  price: {
    fontSize: theme.fontSize.lg,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
  },
  priceSelected: {
    color: theme.colors.primary,
  },
});
