import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { getProfile, updateProfile, uploadProfilePhoto } from '../api/passenger';
import { Avatar } from '../components/Avatar';
import { BottomTabBar } from '../components/BottomTabBar';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { useAuth } from '../context/AuthContext';
import { useAppNavigation } from '../hooks/useAppNavigation';
import { useTabBarScrollVisibility } from '../hooks/useTabBarScrollVisibility';
import { confirmSignOut } from '../lib/confirmSignOut';
import { getFriendlyProfileError } from '../lib/profileErrors';
import { buildSosWhatsAppUrl } from '../lib/supportContact';
import { getTabBarReserve } from '../lib/tabBarLayout';
import { useAuthStore } from '../store/authStore';
import { useRideStore } from '../store/rideStore';
import { theme } from '../theme';
import { compressImage } from '../utils/image';

interface MenuItem {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
}

export function ProfileScreen() {
  const { goBack, navigate } = useAppNavigation();
  const { signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const { visible, onScroll } = useTabBarScrollVisibility();
  const contentPadBottom = getTabBarReserve(insets.bottom) + theme.spacing['2xl'];
  const fullName = useAuthStore((s) => s.fullName);
  const email = useAuthStore((s) => s.email);
  const setFullName = useAuthStore((s) => s.setFullName);
  const activeTrip = useRideStore((s) => s.activeTrip);
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [editVisible, setEditVisible] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPhotoUri, setEditPhotoUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getProfile()
      .then((profile) => {
        setPhone(profile.phone ?? '');
        setAvatarUrl(profile.avatar_url ?? null);
        if (profile.full_name) setFullName(profile.full_name);
      })
      .catch(() => {});
  }, [setFullName]);

  const displayName = fullName || email?.split('@')[0] || 'Usuario';
  const firstName = (fullName || displayName).trim().split(/\s+/)[0] || displayName;

  const handleLogout = () => {
    confirmSignOut(async () => {
      setLoggingOut(true);
      try {
        await signOut();
      } finally {
        // Success usually unmounts via auth redirect; if not, unlock the button.
        if (mountedRef.current) setLoggingOut(false);
      }
    });
  };

  const openEdit = () => {
    setEditFullName(fullName ?? '');
    setEditPhone(phone);
    setEditPhotoUri(null);
    setEditVisible(true);
  };

  const handlePickPhoto = async () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        'No disponible',
        'Cambiar la foto de perfil solo está disponible en el dispositivo (Expo Go).',
      );
      return;
    }

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permiso denegado', 'Necesitamos acceso a la galería para cambiar tu foto.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.8,
    });

    if (!result.canceled && result.assets.length > 0) {
      setEditPhotoUri(result.assets[0].uri);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (editPhotoUri) {
        const compressed = await compressImage(editPhotoUri);
        const uploadResult = await uploadProfilePhoto(compressed.uri, 'avatar.jpg', 'image/jpeg');
        setAvatarUrl(uploadResult.avatar_url ?? uploadResult.file_url);
      }

      const updated = await updateProfile({
        full_name: editFullName.trim(),
        phone: editPhone.trim(),
      });
      if (updated.full_name) setFullName(updated.full_name);
      setPhone(updated.phone ?? '');
      if (updated.avatar_url) setAvatarUrl(updated.avatar_url);
      setEditVisible(false);
      setEditPhotoUri(null);
    } catch (err) {
      if (__DEV__) {
        console.error('[ProfileScreen] handleSave failed', err);
      }
      Alert.alert('Error', getFriendlyProfileError(err));
    } finally {
      setSaving(false);
    }
  };

  const primaryMenu: MenuItem[] = [
    {
      icon: 'create-outline',
      label: 'Editar perfil',
      onPress: openEdit,
    },
    {
      icon: 'card-outline',
      label: 'Métodos de pago',
      onPress: () => navigate('PaymentMethod'),
    },
    {
      icon: 'time-outline',
      label: 'Historial de viajes',
      onPress: () => navigate('TripHistory'),
    },
  ];

  const secondaryMenu: MenuItem[] = [
    {
      icon: 'document-text-outline',
      label: 'Términos y condiciones',
      onPress: () => navigate('Terms', { from: 'profile' }),
    },
    {
      icon: 'help-circle-outline',
      label: 'Soporte',
      onPress: () => navigate('Support'),
    },
    {
      icon: 'shield-checkmark-outline',
      label: 'SOS',
      onPress: () => Linking.openURL(buildSosWhatsAppUrl({ fullName, trip: activeTrip })),
      danger: true,
    },
  ];

  const renderMenuItem = (item: MenuItem, isLast: boolean) => (
    <TouchableOpacity
      key={item.label}
      style={[styles.menuItem, !isLast && styles.menuItemBorder]}
      onPress={item.onPress}
      activeOpacity={0.65}
      accessibilityRole="button"
      accessibilityLabel={item.label}
    >
      <View style={[styles.menuIcon, item.danger && styles.menuIconDanger]}>
        <Ionicons
          name={item.icon}
          size={20}
          color={item.danger ? theme.colors.dangerRed : theme.colors.deepBlue}
        />
      </View>
      <Text style={[styles.menuText, item.danger && styles.menuTextDanger]}>{item.label}</Text>
      <Ionicons name="chevron-forward" size={18} color={theme.colors.mediumGray} />
    </TouchableOpacity>
  );

  const previewUri = editPhotoUri ?? avatarUrl;

  const editModalBody = (
    <View style={styles.modalContent}>
      <View style={styles.modalGrabber} />
      <View style={styles.modalHeader}>
        <Text style={styles.modalTitle}>Editar perfil</Text>
        <TouchableOpacity
          onPress={() => setEditVisible(false)}
          accessibilityRole="button"
          accessibilityLabel="Cerrar"
          hitSlop={8}
        >
          <Ionicons name="close" size={24} color={theme.colors.mediumGray} />
        </TouchableOpacity>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.modalScrollContent,
          { paddingBottom: Math.max(insets.bottom, theme.spacing.xl) },
        ]}
      >
        <TouchableOpacity style={styles.editAvatar} onPress={handlePickPhoto} activeOpacity={0.7}>
          <Avatar uri={previewUri} name={editFullName || displayName} size={80} />
          <View style={styles.editAvatarBadge}>
            <Ionicons name="camera" size={14} color={theme.colors.white} />
          </View>
          <Text style={styles.editAvatarLabel}>Cambiar foto</Text>
        </TouchableOpacity>

        <Input placeholder="Nombre" value={editFullName} onChangeText={setEditFullName} />
        <Input
          placeholder="Teléfono"
          value={editPhone}
          onChangeText={setEditPhone}
          keyboardType="phone-pad"
        />
        <View style={styles.emailRow}>
          <Text style={styles.emailLabel}>Email</Text>
          <Text style={styles.emailValue} numberOfLines={1}>
            {email ?? '—'}
          </Text>
        </View>

        <Button onPress={handleSave} loading={saving} disabled={saving}>
          Guardar
        </Button>
      </ScrollView>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={goBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={22} color={theme.colors.deepBlue} />
        </TouchableOpacity>
        <View style={styles.headerTextBlock}>
          <Text style={styles.kicker}>Cuenta</Text>
          <Text style={styles.headerTitle} accessibilityRole="header">
            Perfil
          </Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>
      <View style={styles.accent} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: contentPadBottom }]}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        bounces
      >
        <View style={styles.profileSection}>
          <View style={styles.avatarRing}>
            <Avatar uri={avatarUrl} name={displayName} size={88} />
          </View>
          <Text style={styles.name}>{fullName || displayName}</Text>
          {email ? <Text style={styles.email}>{email}</Text> : null}
          {phone ? (
            <View style={styles.phoneChip}>
              <Ionicons name="call-outline" size={14} color={theme.colors.primary} />
              <Text style={styles.phoneText}>{phone}</Text>
            </View>
          ) : null}
          <Text style={styles.helloHint}>Hola, {firstName}</Text>
        </View>

        <Text style={styles.sectionLabel}>Preferencias</Text>
        <View style={styles.menuGroup}>
          {primaryMenu.map((item, i) => renderMenuItem(item, i === primaryMenu.length - 1))}
        </View>

        <Text style={styles.sectionLabel}>Ayuda y legal</Text>
        <View style={styles.menuGroup}>
          {secondaryMenu.map((item, i) => renderMenuItem(item, i === secondaryMenu.length - 1))}
        </View>

        <View style={styles.dangerZone}>
          <TouchableOpacity
            style={styles.dangerRow}
            onPress={() => navigate('DeleteAccount')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Eliminar cuenta"
          >
            <Ionicons name="trash-outline" size={20} color={theme.colors.dangerRed} />
            <Text style={styles.dangerText}>Eliminar cuenta</Text>
          </TouchableOpacity>

          <View style={styles.dangerDivider} />

          <TouchableOpacity
            style={styles.dangerRow}
            onPress={handleLogout}
            disabled={loggingOut}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Cerrar sesión"
          >
            <Ionicons name="log-out-outline" size={20} color={theme.colors.dangerRed} />
            <Text style={styles.dangerText}>
              {loggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <BottomTabBar activeTab="profile" visible={visible} />

      <Modal visible={editVisible} animationType="slide" transparent>
        {Platform.OS === 'ios' ? (
          <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding">
            {editModalBody}
          </KeyboardAvoidingView>
        ) : (
          <View style={styles.modalOverlay}>{editModalBody}</View>
        )}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  scroll: { flex: 1 },
  header: {
    backgroundColor: theme.colors.background,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
    ...theme.shadows.card,
  },
  headerTextBlock: {
    flex: 1,
    paddingTop: 2,
  },
  headerSpacer: { width: 40 },
  kicker: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.mediumGray,
    marginBottom: 2,
    letterSpacing: 0.2,
  },
  headerTitle: {
    fontSize: theme.fontSize.xl,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
    letterSpacing: -0.4,
  },
  accent: {
    marginLeft: theme.spacing.md + 40 + theme.spacing.sm,
    width: 36,
    height: 3,
    borderRadius: 2,
    backgroundColor: theme.colors.primary,
    marginBottom: theme.spacing.sm,
  },
  content: {
    paddingHorizontal: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  profileSection: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.xl,
    paddingVertical: theme.spacing.xl,
    paddingHorizontal: theme.spacing.lg,
    gap: theme.spacing.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(13, 43, 69, 0.06)',
    marginBottom: theme.spacing.sm,
    ...theme.shadows.card,
  },
  avatarRing: {
    padding: 4,
    borderRadius: theme.radius.full,
    borderWidth: 2,
    borderColor: theme.colors.surfaceMuted,
    marginBottom: theme.spacing.sm,
  },
  name: {
    fontSize: theme.fontSize.xl,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  email: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
    textAlign: 'center',
  },
  phoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: theme.spacing.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surfaceMuted,
  },
  phoneText: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
  },
  helloHint: {
    marginTop: theme.spacing.sm,
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.primary,
  },
  sectionLabel: {
    marginTop: theme.spacing.sm,
    marginBottom: 6,
    marginLeft: 4,
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.mediumGray,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  menuGroup: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(13, 43, 69, 0.06)',
    ...theme.shadows.card,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: theme.spacing.md,
    gap: theme.spacing.md,
    minHeight: 56,
  },
  menuItemBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(13, 43, 69, 0.06)',
  },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surfaceMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuIconDanger: {
    backgroundColor: 'rgba(229, 57, 53, 0.1)',
  },
  menuText: {
    flex: 1,
    fontSize: theme.fontSize.md,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
  },
  menuTextDanger: {
    color: theme.colors.dangerRed,
  },
  dangerZone: {
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(229, 57, 53, 0.2)',
    overflow: 'hidden',
  },
  dangerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.sm,
    minHeight: 52,
  },
  dangerDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(229, 57, 53, 0.15)',
  },
  dangerText: {
    fontSize: theme.fontSize.md,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.dangerRed,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(13, 43, 69, 0.4)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
    maxHeight: '90%',
  },
  modalGrabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.surfaceMuted,
    marginBottom: theme.spacing.sm,
  },
  modalScrollContent: {
    gap: theme.spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  modalTitle: {
    fontSize: theme.fontSize.lg,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
  },
  editAvatar: {
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  editAvatarBadge: {
    position: 'absolute',
    right: '32%',
    bottom: 28,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: theme.colors.surface,
  },
  editAvatarLabel: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.primary,
  },
  emailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    gap: theme.spacing.md,
  },
  emailLabel: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
  },
  emailValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
});
