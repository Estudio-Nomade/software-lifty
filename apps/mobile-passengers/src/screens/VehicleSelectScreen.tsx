import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { estimateFare, getDirections, requestRide } from '../api/passenger';
import type { FareEstimate } from '../api/types';
import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { PassengerMap } from '../components/Map/PassengerMap';
import type { MarkerData } from '../components/Map/mapHtml';
import { RequestBlockedCard } from '../components/RequestBlockedCard';
import { RideOptionRow } from '../components/RideOptionRow';
import { useAppNavigation } from '../hooks/useAppNavigation';
import { toMapCoordinate } from '../hooks/useLocation';
import { API_DOWN_MESSAGE, API_DOWN_TITLE, isApiUnreachable } from '../lib/apiReachability';
import { decodePolyline } from '../lib/polyline';
import {
  type RideRequestErrorInfo,
  parseFareEstimateError,
  parseRideRequestError,
} from '../lib/rideRequestErrors';
import { type PaymentMethodType, usePaymentStore } from '../store/paymentStore';
import { theme } from '../theme';
import { formatCurrency, formatDistanceKm, formatDurationMin } from '../utils/formatters';

type VehicleId = 'auto' | 'moto';

const VEHICLES: Array<{
  id: VehicleId;
  name: string;
  capacity: string;
  icon: { set: 'ion'; name: 'car-outline' } | { set: 'mci'; name: 'motorbike' };
}> = [
  {
    id: 'auto',
    name: 'Auto',
    capacity: '4 pasajeros',
    icon: { set: 'ion', name: 'car-outline' },
  },
  {
    id: 'moto',
    name: 'Moto',
    capacity: '1 pasajero',
    icon: { set: 'mci', name: 'motorbike' },
  },
];

const PAYMENT_OPTIONS: {
  type: PaymentMethodType;
  id: string;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { type: 'cash', id: 'cash', title: 'Efectivo', icon: 'cash-outline' },
  { type: 'transfer', id: 'transfer', title: 'Transferencia', icon: 'business-outline' },
];

type RoutePreview = {
  distance_km: number;
  duration_minutes: number;
  line: Array<[number, number]>;
};

type RouteStatus = 'idle' | 'loading' | 'ok' | 'error';

function paramText(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function VehicleSelectScreen() {
  const { goBack, replace, navigate } = useAppNavigation();
  const insets = useSafeAreaInsets();
  const methods = usePaymentStore((s) => s.methods);
  const setDefault = usePaymentStore((s) => s.setDefault);
  const defaultMethod = methods.find((m) => m.isDefault) ?? methods[0];
  const selectedPaymentType: PaymentMethodType =
    defaultMethod?.type === 'transfer' ? 'transfer' : 'cash';

  const params = useLocalSearchParams<{
    pickup?: string;
    destination?: string;
    pickupLat?: string;
    pickupLng?: string;
    destLat?: string;
    destLng?: string;
  }>();
  const pickup = paramText(params.pickup);
  const destination = paramText(params.destination);
  const [selected, setSelected] = useState<VehicleId>('auto');
  const [fares, setFares] = useState<Partial<Record<VehicleId, FareEstimate>>>({});
  const [route, setRoute] = useState<RoutePreview | null>(null);
  const [routeStatus, setRouteStatus] = useState<RouteStatus>('idle');
  const [loading, setLoading] = useState(false);
  const [blocked, setBlocked] = useState<RideRequestErrorInfo | null>(null);

  const coords = useMemo(() => {
    const origin_lat = Number(paramText(params.pickupLat));
    const origin_lng = Number(paramText(params.pickupLng));
    const dest_lat = Number(paramText(params.destLat));
    const dest_lng = Number(paramText(params.destLng));
    if ([origin_lat, origin_lng, dest_lat, dest_lng].some(Number.isNaN)) return null;
    return { origin_lat, origin_lng, dest_lat, dest_lng };
  }, [params.pickupLat, params.pickupLng, params.destLat, params.destLng]);

  useEffect(() => {
    if (!coords) {
      setFares({});
      setRoute(null);
      setRouteStatus('idle');
      Alert.alert('Ubicación no disponible', 'No pudimos obtener tu ubicación. Reintentá.');
      return;
    }

    let cancelled = false;
    setFares({});
    setRoute(null);
    setRouteStatus('loading');

    (async () => {
      const [directionsResult, ...fareResults] = await Promise.allSettled([
        getDirections(coords),
        estimateFare({ ...coords, vehicle_type: 'auto' }),
        estimateFare({ ...coords, vehicle_type: 'moto' }),
      ]);
      if (cancelled) return;

      if (directionsResult.status === 'fulfilled') {
        const d = directionsResult.value;
        const line = decodePolyline(d.polyline);
        setRoute({
          distance_km: d.distance_km,
          duration_minutes: d.duration_minutes,
          line,
        });
        setRouteStatus(line.length >= 2 ? 'ok' : 'error');
      } else {
        console.error('[VehicleSelect] directions failed', directionsResult.reason);
        setRoute(null);
        setRouteStatus('error');
      }

      const next: Partial<Record<VehicleId, FareEstimate>> = {};
      let anyFareFailed = false;
      const failReasons: unknown[] = [];
      fareResults.forEach((result, index) => {
        const id: VehicleId = index === 0 ? 'auto' : 'moto';
        if (result.status === 'fulfilled') {
          next[id] = result.value;
        } else {
          anyFareFailed = true;
          failReasons.push(result.reason);
          console.error('[VehicleSelect] fare estimate failed', result.reason);
        }
      });

      setFares(next);

      if (anyFareFailed) {
        if (failReasons.some(isApiUnreachable)) {
          Alert.alert(API_DOWN_TITLE, API_DOWN_MESSAGE);
        } else {
          const zoneFirst =
            failReasons
              .map(parseFareEstimateError)
              .find(
                (info) => info.code === 'OUT_OF_PICKUP_AREA' || info.code === 'OUT_OF_DROPOFF_AREA',
              ) ?? parseFareEstimateError(failReasons[0]);
          Alert.alert(zoneFirst.title, zoneFirst.message);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [coords]);

  const selectedEstimate = fares[selected];
  const continueLabel =
    selectedEstimate != null && Number.isFinite(selectedEstimate.fare)
      ? `Confirmar viaje · ${formatCurrency(selectedEstimate.fare)}`
      : 'Confirmar viaje';

  const summaryDistanceKm =
    route?.distance_km ?? fares.auto?.distance_km ?? fares.moto?.distance_km ?? null;
  const summaryDurationMin =
    route?.duration_minutes ?? fares.auto?.duration_min ?? fares.moto?.duration_min ?? null;

  const mapMarkers: MarkerData[] = useMemo(() => {
    if (!coords) return [];
    return [
      {
        id: 'origin',
        coordinate: [coords.origin_lng, coords.origin_lat],
        color: theme.colors.deepBlue,
        title: 'Origen',
      },
      {
        id: 'dest',
        coordinate: [coords.dest_lng, coords.dest_lat],
        color: theme.colors.dangerRed,
        icon: 'destination',
        title: 'Destino',
      },
    ];
  }, [coords]);

  const mapCenter = useMemo((): [number, number] | null => {
    if (!coords) return null;
    return toMapCoordinate(
      (coords.origin_lat + coords.dest_lat) / 2,
      (coords.origin_lng + coords.dest_lng) / 2,
    );
  }, [coords]);

  const selectPayment = (type: PaymentMethodType) => {
    const preferredId = type === 'cash' ? 'cash' : 'transfer';
    const match = methods.find((m) => m.id === preferredId) ?? methods.find((m) => m.type === type);
    if (match) setDefault(match.id);
  };

  const handleContinue = async () => {
    if (!coords || !selectedEstimate || loading) return;
    setBlocked(null);
    setLoading(true);
    try {
      const trip = await requestRide({
        origin_lat: Number(coords.origin_lat),
        origin_lng: Number(coords.origin_lng),
        dest_lat: Number(coords.dest_lat),
        dest_lng: Number(coords.dest_lng),
        origin_address: pickup || 'Origen',
        dest_address: destination || 'Destino',
        vehicle_type: selected,
        distance_km: Number(selectedEstimate.distance_km),
        duration_minutes: Number(selectedEstimate.duration_min),
        payment_method: selectedPaymentType,
      });
      replace('ConnectingDriver', { tripId: String(trip.id) });
    } catch (err) {
      console.error('[VehicleSelect] requestRide failed', err);
      const info = parseRideRequestError(err);
      setBlocked(info);
      if (info.code === 'UNKNOWN') {
        Alert.alert(info.title, info.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const routeChipLabel = (() => {
    if (routeStatus === 'loading') return 'Calculando ruta…';
    if (summaryDistanceKm != null || summaryDurationMin != null) {
      return `${formatDistanceKm(summaryDistanceKm)} · ${formatDurationMin(summaryDurationMin)}`;
    }
    if (routeStatus === 'error') return 'No pudimos trazar la ruta';
    return '—';
  })();

  const paymentTitle =
    PAYMENT_OPTIONS.find((o) => o.type === selectedPaymentType)?.title ?? 'Efectivo';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.mapContainer}>
        {mapCenter ? (
          <PassengerMap
            centerCoordinate={mapCenter}
            userLocation={null}
            followUserLocation={false}
            markers={mapMarkers}
            routeLine={route?.line ?? []}
            style={styles.mapFill}
            bottomControlsOffset={12}
          />
        ) : (
          <View style={[styles.mapFill, styles.mapPlaceholder]} />
        )}

        <View style={[styles.topChrome, { paddingTop: theme.spacing.sm }]}>
          <IconButton icon="chevron-back" onPress={goBack} accessibilityLabel="Volver" />
          <View style={styles.routeChip}>
            <Ionicons name="navigate-outline" size={14} color={theme.colors.primary} />
            <Text style={styles.routeChipText}>{routeChipLabel}</Text>
          </View>
          <View style={styles.topSpacer} />
        </View>
      </View>

      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, theme.spacing.md) }]}>
        <View style={styles.handle} />

        <View style={styles.routeBlock}>
          <View style={styles.routeDots}>
            <View style={styles.dotOrigin} />
            <View style={styles.routeLine} />
            <View style={styles.dotDest} />
          </View>
          <View style={styles.routeTexts}>
            <Text style={styles.routeAddr} numberOfLines={1}>
              {pickup || 'Origen'}
            </Text>
            <Text style={styles.routeAddr} numberOfLines={1}>
              {destination || 'Destino'}
            </Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Elegí tu viaje</Text>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {VEHICLES.map((v) => {
            const estimate = fares[v.id];
            return (
              <RideOptionRow
                key={v.id}
                title={v.name}
                capacityLabel={v.capacity}
                etaLabel={estimate ? formatDurationMin(estimate.duration_min) : undefined}
                priceLabel={estimate ? formatCurrency(estimate.fare) : '—'}
                selected={selected === v.id}
                onPress={() => setSelected(v.id)}
                icon={v.icon}
              />
            );
          })}

          <View style={styles.paymentRow}>
            <View style={styles.paymentInfo}>
              <Ionicons
                name={selectedPaymentType === 'cash' ? 'cash-outline' : 'business-outline'}
                size={18}
                color={theme.colors.deepBlue}
              />
              <Text style={styles.paymentLabel}>{paymentTitle}</Text>
            </View>
            <View style={styles.paymentOptions}>
              {PAYMENT_OPTIONS.map((opt) => {
                const active = selectedPaymentType === opt.type;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.paymentChip, active && styles.paymentChipActive]}
                    onPress={() => selectPayment(opt.type)}
                    activeOpacity={0.85}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={opt.title}
                  >
                    <Text style={[styles.paymentChipText, active && styles.paymentChipTextActive]}>
                      {opt.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {blocked ? (
            <RequestBlockedCard
              info={blocked}
              onOpenHistory={() => navigate('TripHistory')}
              onOpenSupport={() => navigate('Support')}
            />
          ) : null}
        </ScrollView>

        <Button
          variant="cta"
          onPress={() => {
            void handleContinue();
          }}
          loading={loading}
          disabled={!selectedEstimate || loading}
          style={styles.solicitarBtn}
        >
          {continueLabel}
        </Button>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  mapContainer: {
    flex: 1,
    minHeight: 220,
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
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md,
    gap: theme.spacing.sm,
    zIndex: 12,
  },
  topSpacer: {
    width: theme.dimensions.iconButton,
  },
  routeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
    borderRadius: theme.radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    ...theme.elevation.float,
  },
  routeChipText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.sm,
    maxHeight: '58%',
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
  routeBlock: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    marginBottom: theme.spacing.md,
    paddingHorizontal: theme.spacing.xs,
  },
  routeDots: {
    width: 14,
    alignItems: 'center',
    paddingVertical: 4,
  },
  dotOrigin: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.primary,
  },
  routeLine: {
    flex: 1,
    width: 2,
    backgroundColor: theme.colors.borderStrong,
    marginVertical: 4,
  },
  dotDest: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.deepBlue,
  },
  routeTexts: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  routeAddr: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
  },
  sectionTitle: {
    fontSize: theme.fontSize.xl,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
    letterSpacing: -0.3,
    marginBottom: theme.spacing.sm,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: theme.spacing.sm,
    paddingBottom: theme.spacing.sm,
  },
  paymentRow: {
    marginTop: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  paymentInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  paymentLabel: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  paymentOptions: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  paymentChip: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.full,
    borderWidth: 1.5,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.sm,
  },
  paymentChipActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryLight,
  },
  paymentChipText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  paymentChipTextActive: {
    color: theme.colors.primary,
  },
  solicitarBtn: {
    width: '100%',
    marginTop: theme.spacing.md,
  },
});
