import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { theme } from '../../theme';

interface DestinationSearchPillProps {
  onPress: () => void;
}

export function DestinationSearchPill({ onPress }: DestinationSearchPillProps) {
  return (
    <TouchableOpacity
      style={styles.pill}
      onPress={onPress}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel="¿A dónde vamos?"
    >
      <View style={styles.iconCircle}>
        <Ionicons name="search" size={18} color={theme.colors.deepBlue} />
      </View>
      <Text style={styles.label} numberOfLines={1}>
        ¿A dónde vamos?
      </Text>
      <View style={styles.cta}>
        <Ionicons name="arrow-forward" size={18} color={theme.colors.white} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.full,
    marginHorizontal: theme.spacing.md,
    paddingLeft: theme.spacing.sm,
    paddingRight: theme.spacing.xs,
    paddingVertical: theme.spacing.xs,
    gap: theme.spacing.sm,
    minHeight: theme.dimensions.inputHeight,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    ...theme.elevation.float,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surfaceMuted,
  },
  label: {
    flex: 1,
    fontSize: theme.fontSize.md,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
  },
  cta: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primary,
    ...theme.shadows.button,
  },
});
