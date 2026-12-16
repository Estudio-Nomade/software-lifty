import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  BackHandler,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { cancelRide, getActiveRide, getCancelPreview } from '../api/passenger';
import type { TripStatus } from '../api/types';
import { Avatar } from '../components/Avatar';
import { IconButton } from '../components/IconButton';
import { PassengerMap } from '../components/Map/PassengerMap';
import {
  StatusTimeline,
  type StatusTimelineStep,
  type TimelineStepState,
} from '../components/StatusTimeline';
import { useAppNavigation } from '../hooks/useAppNavigation';
import { useDriverRoute } from '../hooks/useDriverRoute';
import { requestFreshPosition, toMapCoordinate, useLocation } from '../hooks/useLocation';
import { subscribeToDriverLocation, subscribeToPassengerChannel } from '../lib/realtime';
import { useAuthStore } from '../store/authStore';
import { useRideStore } from '../store/rideStore';
import { theme } from '../theme';

const LIVE_STATUSES = ['accepted', 'en_route', 'waiting', 'in_trip'];

function statusHeadline(status: TripStatus | string | undefined): string {
  switch (status) {
    case 'waiting':
      return 'El conductor llegó';
    case 'en_route':
      return 'Tu conductor viene en camino';
    case 'accepted':
      return 'Conductor asignado';
    case 'in_trip':
      return 'Viaje en curso';
    case 'completed':
      return 'Viaje completado';
    case 'request_received':
    case 'offered':
      return 'Buscando conductor';
    default:
      return 'Viaje en curso';
  }
}

function buildTimeline(status: TripStatus | string | undefined): StatusTimelineStep[] {
  const order = ['accepted', 'en_route', 'waiting', 'in_trip'] as const;
  const labels: Record<(typeof order)[number], string> = {
    accepted: 'Conductor asignado',
    en_route: 'En camino a tu ubicación',
    waiting: 'En el punto de encuentro',
    in_trip: 'Viaje en curso',
  };

  const idx = order.indexOf(status as (typeof order)[number]);
  const currentIdx = idx >= 0 ? idx : 0;

  return order.map((id, i) => {
    let state: TimelineStepState = 'upcoming';
    if (i < currentIdx) state = 'done';
    else if (i === currentIdx) state = 'current';
    return { id, label: labels[id], state };
  });
}

export function TripInProgressScreen() {
  const { navigate, replace } = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { current } = useLocation();
  const userId = useAuthStore((s) => s.userId);
  const activeTrip = useRideStore((s) => s.activeTrip);
  const setActiveTrip = useRideStore((s) => s.setActiveTrip);
  const driverLocation = useRideStore((s) => s.driverLocation);
  const setDriverLocation = useRideStore((s) => s.setDriverLocation);
  const reset = useRideStore((s) => s.reset);
  const [recenterKey, setRecenterKey] = useState(0);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (activeTrip) return;
    getActiveRide()
      .then((t) => {
        if (t) setActiveTrip(t);
      })
      .catch(() => {});
  }, [activeTrip, setActiveTrip]);

  useEffect(() => {
    if (!userId) return;
    return subscribeToPassengerChannel(userId, (incoming) => {
      const status = incoming?.status;
      if (!status) return;
      if (status === 'cancelled' || status === 'cancelled_early' || status === 'cancelled_late') {
        reset();
        replace('Home');
        return;
      }
      const prev = useRideStore.getState().activeTrip;
      const merged = { ...(prev ?? {}), ...incoming };
      if (incoming.driver_lat == null && prev?.driver_lat != null) {
        merged.driver_lat = prev.driver_lat;
      }
      if (incoming.driver_lng == null && prev?.driver_lng != null) {
        merged.driver_lng = prev.driver_lng;
      }
      setActiveTrip(merged);
      if (status === 'completed') {
        replace('TripComplete');
      }
    });
  }, [userId, reset, replace, setActiveTrip]);

  useEffect(() => {
    if (!activeTrip?.id) return;
    const tripId = activeTrip.id;
    const unsubscribe = subscribeToDriverLocation(tripId, (loc) => {
      const t = useRideStore.getState().activeTrip;
      if (t?.driver_id && loc?.driver_id && t.driver_id !== loc.driver_id) return;
      useRideStore.getState().setDriverLocation({
        lat: loc.lat,
        lng: loc.lng,
        heading: loc.heading ?? null,
      });
    });
    return () => unsubscribe?.();
  }, [activeTrip?.id]);

  useEffect(() => {
    const live = LIVE_STATUSES.includes(activeTrip?.status ?? '');
    if (!live || !activeTrip?.driver_id) {
      setDriverLocation(null);
    }
  }, [activeTrip?.status, activeTrip?.driver_id, setDriverLocation]);

  useEffect(() => {
    const tripId = activeTrip?.id;
    const status = activeTrip?.status ?? '';
    if (!tripId || !LIVE_STATUSES.includes(status) || !activeTrip?.driver_id) return;

    let cancelled = false;
    const tick = async () => {
      const t = await getActiveRide().catch(() => null);
      if (cancelled || !t || t.id !== tripId) return;
      if (typeof t.driver_lat !== 'number' || typeof t.driver_lng !== 'number') return;

      const store = useRideStore.getState();
      const prevLoc = store.driverLocation;
      const sameCoords =
        prevLoc != null && prevLoc.lat === t.driver_lat && prevLoc.lng === t.driver_lng;
      if (!sameCoords) {
        store.setDriverLocation({
          lat: t.driver_lat,
          lng: t.driver_lng,
          heading: prevLoc?.heading ?? null,
        });
      }

      const prev = store.activeTrip;
      if (
        prev?.id === tripId &&
        (prev.driver_lat !== t.driver_lat || prev.driver_lng !== t.driver_lng)
      ) {
        store.setActiveTrip({
          ...prev,
          driver_lat: t.driver_lat,
          driver_lng: t.driver_lng,
        });
      }
    };

    void tick();
    const id = setInterval(tick, 4000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [activeTrip?.id, activeTrip?.status, activeTrip?.driver_id]);

  const trip = activeTrip;

  const handleCancel = async () => {
    if (!trip?.id) {
      replace('Home');
      return;
    }
    try {
      const preview = await getCancelPreview(trip.id).catch(() => ({
        copy: '¿Confirmás la cancelación?',
        can_cancel: true,
      }));
      Alert.alert('Cancelar viaje', preview.copy, [
        { text: 'No', style: 'cancel' },
        {
          text: 'Sí, cancelar',
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelRide(trip.id);
              reset();
              replace('Home');
            } catch {
              Alert.alert('Error', 'No se pudo cancelar el viaje. Intentalo de nuevo.');
            }
          },
        },
      ]);
    } catch {
      Alert.alert('Error', 'No se pudo cancelar el viaje. Intentalo de nuevo.');
    }
  };

  const driverLat = driverLocation?.lat ?? trip?.driver_lat ?? null;
  const driverLng = driverLocation?.lng ?? trip?.driver_lng ?? null;

  const driverCoord: [number, number] | null =
    driverLat != null && driverLng != null ? [driverLng, driverLat] : null;

  const passengerCoord: [number, number] | null = current
    ? toMapCoordinate(current.lat, current.lng)
    : null;

  const originCoord: [number, number] | null =
    trip?.origin_lat != null && trip?.origin_lng != null
      ? [trip.origin_lng, trip.origin_lat]
      : null;

  const mapCenter = driverCoord ?? passengerCoord ?? originCoord;

  const routeTargetLat =
    trip?.status === 'in_trip'
      ? trip.dest_lat
      : trip?.status === 'accepted' || trip?.status === 'en_route'
        ? trip.origin_lat
        : null;
  const routeTargetLng =
    trip?.status === 'in_trip'
      ? trip.dest_lng
      : trip?.status === 'accepted' || trip?.status === 'en_route'
        ? trip.origin_lng
        : null;

  const routeCoords = useDriverRoute(driverLat, driverLng, routeTargetLat, routeTargetLng);

  const markers = [
    ...(trip?.origin_lat != null && trip?.origin_lng != null
      ? [
          {
            id: 'origin',
            coordinate: [trip.origin_lng, trip.origin_lat] as [number, number],
            color: theme.colors.deepBlue,
            title: 'Origen',
          },
        ]
      : []),
    ...(trip?.dest_lat != null && trip?.dest_lng != null
      ? [
          {
            id: 'destination',
            coordinate: [trip.dest_lng, trip.dest_lat] as [number, number],
            title: 'Destino',
            icon: 'destination' as const,
          },
        ]
      : []),
    ...(driverCoord
      ? [
          {
            id: 'driver',
            coordinate: driverCoord,
            title: 'Conductor',
            ...(trip?.driver_avatar_url
              ? { avatarUrl: trip.driver_avatar_url }
              : { icon: 'car' as const }),
          },
        ]
      : []),
  ];

  const vehicleLabel =
    [trip?.vehicle_brand, trip?.vehicle_model].filter(Boolean).join(' ') || 'Vehículo';
  const vehicleColor = trip?.vehicle_color?.trim();
  const statusLabel = statusHeadline(trip?.status);
  const showVerificationCode = Boolean(trip?.verification_code);
  const canCancel =
    trip?.status === 'accepted' || trip?.status === 'en_route' || trip?.status === 'waiting';
  const timeline = useMemo(() => buildTimeline(trip?.status), [trip?.status]);
  const ratingLabel =
    trip?.driver_rating != null && Number.isFinite(trip.driver_rating)
      ? `⭐ ${trip.driver_rating}`
      : null;

  const peeker = statusLabel;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.mapArea}>
        {mapCenter ? (
          <PassengerMap
            centerCoordinate={mapCenter}
            followUserLocation={false}
            userLocation={null}
            markers={markers}
            routeLine={routeCoords.length > 0 ? routeCoords : undefined}
            recenterKey={recenterKey}
            style={styles.mapFill}
            bottomControlsOffset={8}
          />
        ) : (
          <View style={[styles.mapFill, styles.mapPlaceholder]} />
        )}

        <View style={styles.topChrome}>
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusPillText} numberOfLines={1}>
              {peeker}
            </Text>
          </View>
        </View>

        <IconButton
          icon="locate-outline"
          accessibilityLabel="Centrar mapa"
          onPress={() => {
            void requestFreshPosition().finally(() => setRecenterKey((k) => k + 1));
          }}
          style={styles.recenterButton}
        />
      </View>

      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, theme.spacing.md) }]}>
        <View style={styles.handle} />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.sheetContent}
        >
          <View style={styles.driverRow}>
            <Avatar uri={trip?.driver_avatar_url} name={trip?.driver_name ?? ''} size={56} />
            <View style={styles.driverInfo}>
              <Text style={styles.statusText}>{statusLabel}</Text>
              <Text style={styles.driverName}>{trip?.driver_name ?? 'Tu conductor'}</Text>
              <View style={styles.metaRow}>
                {ratingLabel ? <Text style={styles.metaText}>{ratingLabel}</Text> : null}
                <Text style={styles.metaText}>{vehicleLabel}</Text>
                {vehicleColor ? <Text style={styles.metaText}>{vehicleColor}</Text> : null}
                {trip?.vehicle_plate ? (
                  <Text style={styles.metaText}>{trip.vehicle_plate}</Text>
                ) : null}
              </View>
            </View>
          </View>

          {showVerificationCode ? (
            <View style={styles.codeCard} accessibilityLabel="Código de verificación">
              <Text style={styles.codeLabel}>Código de verificación</Text>
              <Text style={styles.codeValue}>{trip?.verification_code}</Text>
              <Text style={styles.codeHint}>Dale este código al conductor para iniciar</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <ActionCircle
              icon="chatbubble-ellipses-outline"
              label="Mensaje"
              onPress={() => navigate('Chat')}
            />
            {trip?.driver_phone ? (
              <ActionCircle
                icon="call-outline"
                label="Llamar"
                onPress={() => {
                  Linking.openURL(`tel:${trip.driver_phone}`).catch(() => {});
                }}
              />
            ) : null}
            {canCancel ? (
              <ActionCircle icon="close-outline" label="Cancelar" danger onPress={handleCancel} />
            ) : null}
          </View>

          <StatusTimeline steps={timeline} />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function ActionCircle({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <TouchableOpacity
      style={styles.actionItem}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={[styles.actionCircle, danger && styles.actionCircleDanger]}>
        <Ionicons
          name={icon}
          size={22}
          color={danger ? theme.colors.dangerRed : theme.colors.deepBlue}
        />
      </View>
      <Text style={[styles.actionLabel, danger && styles.actionLabelDanger]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  mapArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  mapFill: {
    flex: 1,
  },
  mapPlaceholder: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  topChrome: {
    position: 'absolute',
    top: theme.spacing.md,
    left: theme.spacing.md,
    right: theme.spacing.md + 52,
    zIndex: 10,
  },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
    borderRadius: theme.radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    ...theme.elevation.float,
    maxWidth: '100%',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.primary,
  },
  statusPillText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  recenterButton: {
    position: 'absolute',
    top: theme.spacing.md,
    right: theme.spacing.md,
    zIndex: 10,
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.sm,
    maxHeight: '48%',
    ...theme.elevation.sheet,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.colors.surfaceMuted,
    marginBottom: theme.spacing.md,
  },
  sheetContent: {
    gap: theme.spacing.md,
    paddingBottom: theme.spacing.sm,
  },
  driverRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    alignItems: 'center',
  },
  driverInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  statusText: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.primary,
  },
  driverName: {
    fontSize: theme.fontSize.lg,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    flexWrap: 'wrap',
  },
  ratingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
    flexShrink: 1,
  },
  codeCard: {
    backgroundColor: theme.colors.primaryLight,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: theme.colors.primaryMuted,
  },
  codeLabel: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.mediumGray,
  },
  codeValue: {
    fontSize: theme.fontSize['3xl'],
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
    letterSpacing: 4,
  },
  codeHint: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    paddingVertical: theme.spacing.xs,
  },
  actionItem: {
    alignItems: 'center',
    gap: 6,
    minWidth: 72,
  },
  actionCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surfaceMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  actionCircleDanger: {
    backgroundColor: 'rgba(229, 57, 53, 0.08)',
    borderColor: 'rgba(229, 57, 53, 0.2)',
  },
  actionLabel: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
  },
  actionLabelDanger: {
    color: theme.colors.dangerRed,
  },
});
