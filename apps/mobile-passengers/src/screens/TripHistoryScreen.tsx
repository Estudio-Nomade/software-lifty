import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { getRideHistory } from '../api/passenger';
import type { Trip } from '../api/types';
import { BottomTabBar } from '../components/BottomTabBar';
import { useAppNavigation } from '../hooks/useAppNavigation';
import { useTabBarScrollVisibility } from '../hooks/useTabBarScrollVisibility';
import { getTabBarReserve } from '../lib/tabBarLayout';
import { buildCompletionHistoryView } from '../lib/tripCompletionHistory';
import { theme } from '../theme';
import { formatCurrency } from '../utils/formatters';

const LIMIT = 20;

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: 'Pendiente', color: theme.colors.amber },
  offered: { label: 'Ofertado', color: theme.colors.amber },
  request_received: { label: 'Solicitado', color: theme.colors.amber },
  accepted: { label: 'Conductor asignado', color: theme.colors.deepBlue },
  en_route: { label: 'En camino', color: theme.colors.deepBlue },
  waiting: { label: 'Conductor llegó', color: theme.colors.deepBlue },
  completed: { label: 'Completado', color: theme.colors.primary },
  cancelled: { label: 'Cancelado', color: theme.colors.dangerRed },
  cancelled_early: { label: 'Cancelado', color: theme.colors.dangerRed },
  cancelled_late: { label: 'Cancelado', color: theme.colors.dangerRed },
  rejected: { label: 'Rechazado', color: theme.colors.mediumGray },
  expired: { label: 'Sin conductor', color: theme.colors.mediumGray },
  rated: { label: 'Completado', color: theme.colors.primary },
};

function statusMeta(trip: Trip): { label: string; color: string } {
  if (trip.cancel_stage === 'pre_asignacion') {
    return { label: 'Búsqueda cancelada', color: theme.colors.mediumGray };
  }
  if (trip.status === 'expired' || trip.cancel_reason === 'auto_timeout') {
    return { label: 'Sin conductor', color: theme.colors.mediumGray };
  }
  return STATUS_MAP[trip.status] ?? { label: trip.status, color: theme.colors.mediumGray };
}

function isPenalizableCancel(trip: Trip): boolean {
  if (!trip.status.startsWith('cancelled')) return false;
  if (trip.cancel_stage === 'pre_asignacion') return false;
  if (trip.cancel_reason === 'auto_timeout') return false;
  return trip.cancel_stage === 'en_camino' || trip.cancel_stage === 'llegado' || !trip.cancel_stage;
}

function formatDate(iso: string) {
  const date = new Date(iso);
  return date.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTime(iso: string) {
  const date = new Date(iso);
  return date.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function shortAddress(address: string) {
  const parts = address.split(',');
  return parts[0]?.trim() || address;
}

/** Soft chip fill from brand hex (#RRGGBB + alpha). */
function softFill(hex: string, alphaHex = '1A') {
  if (hex.startsWith('#') && hex.length === 7) return `${hex}${alphaHex}`;
  return theme.colors.surfaceMuted;
}

function TripCard({ trip, onSupport }: { trip: Trip; onSupport: () => void }) {
  const status = statusMeta(trip);
  const showSupport = isPenalizableCancel(trip);
  const completion = buildCompletionHistoryView(trip);

  return (
    <View style={styles.tripCard} accessibilityRole="summary">
      <View style={styles.tripHeader}>
        <View style={styles.dateBlock}>
          <Text style={styles.tripDate}>{formatDate(trip.created_at)}</Text>
          <Text style={styles.tripTime}>{formatTime(trip.created_at)}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: softFill(status.color) }]}>
          <View style={[styles.statusDot, { backgroundColor: status.color }]} />
          <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
        </View>
      </View>

      <View style={styles.tripAddress}>
        <View style={styles.addressRow}>
          <View style={styles.railCol}>
            <View style={styles.dotPickup} />
            <View style={styles.railLine} />
          </View>
          <Text style={styles.addressText} numberOfLines={1}>
            {trip.origin_address ? shortAddress(trip.origin_address) : '—'}
          </Text>
        </View>
        <View style={styles.addressRow}>
          <View style={styles.railCol}>
            <View style={styles.dotDest} />
          </View>
          <Text style={styles.addressText} numberOfLines={1}>
            {trip.dest_address ? shortAddress(trip.dest_address) : '—'}
          </Text>
        </View>
      </View>

      <View style={styles.tripFooter}>
        <Text style={styles.tripFare}>
          {trip.total_fare != null ? formatCurrency(trip.total_fare) : '—'}
        </Text>
        {trip.driver_name ? (
          <View style={styles.driverRow}>
            <Ionicons name="person-outline" size={14} color={theme.colors.primary} />
            <Text style={styles.driverName} numberOfLines={1}>
              {trip.driver_name}
            </Text>
          </View>
        ) : null}
      </View>

      {completion ? (
        <View style={styles.completionSection}>
          <Text style={styles.completionTitle}>{completion.title}</Text>
          <View style={styles.completionBody}>
            {completion.badge ? (
              <View
                style={[
                  styles.completionBadge,
                  {
                    backgroundColor: softFill(
                      completion.badge.kind === 'exception'
                        ? theme.colors.amber
                        : theme.colors.primary,
                    ),
                  },
                ]}
              >
                <Text
                  style={[
                    styles.completionBadgeText,
                    {
                      color:
                        completion.badge.kind === 'exception'
                          ? theme.colors.amber
                          : theme.colors.primary,
                    },
                  ]}
                >
                  {completion.badge.label}
                </Text>
              </View>
            ) : null}
            {completion.reasonLine ? (
              <Text style={styles.completionReason}>{completion.reasonLine}</Text>
            ) : null}
            {completion.noteLine ? (
              <Text style={styles.completionNote} numberOfLines={2}>
                {completion.noteLine}
              </Text>
            ) : null}
            {completion.distanceLine ? (
              <Text style={styles.completionDistance}>{completion.distanceLine}</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {showSupport ? (
        <TouchableOpacity
          onPress={onSupport}
          style={styles.supportBtn}
          accessibilityRole="button"
          accessibilityLabel="Contactar soporte"
        >
          <Ionicons name="headset-outline" size={16} color={theme.colors.primary} />
          <Text style={styles.supportLink}>Contactar soporte</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function TripHistoryScreen() {
  const { goBack, navigate } = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { visible, onScroll } = useTabBarScrollVisibility();
  const contentPadBottom = getTabBarReserve(insets.bottom) + theme.spacing['2xl'];
  const [page, setPage] = useState(1);
  const [allTrips, setAllTrips] = useState<Trip[]>([]);

  const { isLoading, error, isFetching, refetch, data } = useQuery<Trip[]>({
    queryKey: ['trip-history', page],
    queryFn: () => getRideHistory(page, LIMIT),
  });

  useEffect(() => {
    if (data && Array.isArray(data)) {
      setAllTrips((prev) => (page === 1 ? data : [...prev, ...data]));
    }
  }, [data, page]);

  const isInitialLoading = isLoading && page === 1;
  const hasMore = Array.isArray(data) && data.length === LIMIT;

  const handleLoadMore = () => {
    if (!isFetching && hasMore) {
      setPage((prev) => prev + 1);
    }
  };

  const renderHeader = () => (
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
        <Text style={styles.kicker}>Tu actividad</Text>
        <Text style={styles.title} accessibilityRole="header">
          Historial de viajes
        </Text>
      </View>
      <View style={styles.headerSpacer} />
    </View>
  );

  const renderErrorFooter = () => {
    if (!error) return null;
    return (
      <View style={styles.errorFooter}>
        <Ionicons name="cloud-offline-outline" size={20} color={theme.colors.dangerRed} />
        <Text style={styles.errorFooterText}>Error al cargar más viajes</Text>
        <TouchableOpacity onPress={() => refetch()}>
          <Text style={styles.retryInlineText}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    );
  };

  let content: React.ReactNode;

  if (isInitialLoading) {
    content = (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  } else if (error && allTrips.length === 0) {
    content = (
      <View style={styles.centered}>
        <View style={styles.emptyIconWrap}>
          <Ionicons name="cloud-offline-outline" size={32} color={theme.colors.mediumGray} />
        </View>
        <Text style={styles.errorText}>No se pudo cargar</Text>
        <Text style={styles.emptySub}>Revisá tu conexión e intentá de nuevo.</Text>
        <TouchableOpacity
          onPress={() => refetch()}
          style={styles.retryBtn}
          accessibilityRole="button"
          accessibilityLabel="Reintentar"
        >
          <Text style={styles.retryText}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    );
  } else if (allTrips.length === 0) {
    content = (
      <View style={styles.centered} accessibilityLabel="Sin viajes aún">
        <View style={styles.emptyIconWrap}>
          <Ionicons name="map-outline" size={32} color={theme.colors.primary} />
        </View>
        <Text style={styles.emptyTitle}>Sin viajes aún</Text>
        <Text style={styles.emptySub}>Tus viajes van a aparecer acá después del primero.</Text>
        <TouchableOpacity
          style={styles.emptyCta}
          onPress={() => navigate('Home')}
          accessibilityRole="button"
          accessibilityLabel="Pedir un viaje"
        >
          <Text style={styles.emptyCtaText}>Pedir un viaje</Text>
          <Ionicons name="arrow-forward" size={16} color={theme.colors.white} />
        </TouchableOpacity>
      </View>
    );
  } else {
    content = (
      <FlatList
        style={styles.list}
        data={allTrips}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <TripCard trip={item} onSupport={() => navigate('Support')} />}
        contentContainerStyle={[styles.listContent, { paddingBottom: contentPadBottom }]}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.3}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        ListFooterComponent={
          <>
            {isFetching && (
              <ActivityIndicator
                size="small"
                color={theme.colors.primary}
                style={{ paddingVertical: theme.spacing.md }}
              />
            )}
            {renderErrorFooter()}
          </>
        }
      />
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {renderHeader()}
      <View style={styles.accent} />
      <View style={styles.body}>{content}</View>
      <BottomTabBar activeTab="trips" visible={visible} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  body: { flex: 1 },
  list: { flex: 1 },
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
  title: {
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
  listContent: {
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.sm,
    gap: theme.spacing.md,
  },
  tripCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(13, 43, 69, 0.06)',
    ...theme.shadows.card,
  },
  tripHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  dateBlock: {
    flex: 1,
    gap: 2,
  },
  tripDate: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  tripTime: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.semibold,
  },
  tripAddress: {
    gap: 0,
    paddingVertical: 2,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    minHeight: 22,
  },
  railCol: {
    width: 12,
    alignItems: 'center',
  },
  railLine: {
    width: 2,
    flex: 1,
    minHeight: 10,
    backgroundColor: theme.colors.surfaceMuted,
    marginVertical: 2,
  },
  dotPickup: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.primary,
    borderWidth: 2,
    borderColor: theme.colors.surfaceMuted,
  },
  dotDest: {
    width: 10,
    height: 10,
    borderRadius: 3,
    backgroundColor: theme.colors.deepBlue,
  },
  addressText: {
    flex: 1,
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
    paddingBottom: 6,
  },
  tripFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingTop: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(13, 43, 69, 0.06)',
  },
  tripFare: {
    fontSize: theme.fontSize.lg,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
    letterSpacing: -0.3,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '50%',
  },
  driverName: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.primary,
  },
  supportBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  supportLink: {
    color: theme.colors.primary,
    fontFamily: theme.fontFamily.semibold,
    fontSize: theme.fontSize.sm,
  },
  completionSection: {
    marginTop: theme.spacing.xs,
    paddingTop: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(13, 43, 69, 0.08)',
    gap: theme.spacing.xs,
  },
  completionTitle: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.mediumGray,
  },
  completionBody: {
    gap: 4,
  },
  completionBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  completionBadgeText: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.semibold,
  },
  completionReason: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  completionNote: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
  },
  completionDistance: {
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xl,
  },
  emptyIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.sm,
    ...theme.shadows.card,
  },
  emptyTitle: {
    fontSize: theme.fontSize.lg,
    fontFamily: theme.fontFamily.bold,
    color: theme.colors.deepBlue,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
  },
  emptyCta: {
    marginTop: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 14,
    borderRadius: theme.radius.buttonRadius,
    ...theme.shadows.button,
  },
  emptyCtaText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.white,
  },
  errorText: {
    fontSize: theme.fontSize.md,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.dangerRed,
  },
  retryBtn: {
    marginTop: theme.spacing.sm,
    paddingVertical: theme.spacing.sm + 2,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
  },
  retryText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.white,
  },
  errorFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  errorFooterText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.dangerRed,
  },
  retryInlineText: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.primary,
  },
});
