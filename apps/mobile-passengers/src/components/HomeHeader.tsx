import { Ionicons } from '@expo/vector-icons';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAppNavigation } from '../hooks/useAppNavigation';
import { useAuthStore } from '../store/authStore';
import { useNotificationsStore } from '../store/notificationsStore';
import { theme } from '../theme';
import { Avatar } from './Avatar';

const MARK_L = require('../../assets/lifty-mark-l.png');

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

type HomeHeaderProps = {
  /** null/undefined/false → first-trip copy; true → post-first-trip */
  hasCompletedTrip?: boolean | null;
};

export function HomeHeader({ hasCompletedTrip = null }: HomeHeaderProps) {
  const { navigate } = useAppNavigation();
  const fullName = useAuthStore((s) => s.fullName);
  const email = useAuthStore((s) => s.email);
  const unreadCount = useNotificationsStore((s) => s.unreadCount);
  const displayName = fullName?.trim().split(/\s+/)[0] || email?.split('@')[0] || 'vos';
  const greeting = greetingForHour(new Date().getHours());
  const headline = hasCompletedTrip === true ? 'Listo para el próximo' : 'Tu próximo viaje';

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.brandRow}>
          <Image
            source={MARK_L}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="Lifty"
          />
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.notifBtn}
            activeOpacity={0.7}
            accessibilityLabel="Notificaciones"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => navigate('Notifications')}
          >
            <Ionicons name="notifications-outline" size={22} color={theme.colors.deepBlue} />
            {unreadCount > 0 ? <View style={styles.notifDot} /> : null}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigate('Profile')}
            accessibilityLabel="Perfil"
            activeOpacity={0.85}
          >
            <Avatar uri={null} name={fullName || displayName} size={36} />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.greeting}>
        {greeting}, {displayName}
      </Text>
      <Text style={styles.headline} accessibilityRole="header">
        {headline}
      </Text>
      <View style={styles.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.md,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    width: 32,
    height: 40,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  notifBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.amber,
    borderWidth: 1.5,
    borderColor: theme.colors.background,
  },
  greeting: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.mediumGray,
    marginBottom: 4,
  },
  headline: {
    ...theme.fontStyles.editorial,
    fontFamily: theme.fontFamily.bold,
  },
  accent: {
    marginTop: theme.spacing.sm,
    width: 36,
    height: 3,
    borderRadius: 2,
    backgroundColor: theme.colors.primary,
  },
});
