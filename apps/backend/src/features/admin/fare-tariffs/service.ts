import { broadcastPlatformConfigUpdated } from '../../../shared/lib/broadcast';
import {
  type KmTramoLive,
  applyDraftFareTariff,
  getDraftFareTariff,
  getFareTariffApplyHistory,
  getLiveFareTariff,
  previewFareFromSource,
  proposeDraftFromFuel,
  saveDraftFareTariff,
} from '../../../shared/lib/fuel-pricing';

export const fareTariffsService = {
  async getLive() {
    return getLiveFareTariff('auto');
  },

  async getDraft() {
    return getDraftFareTariff('auto');
  },

  async putDraft(
    data: {
      vehicle_type?: string;
      tarifa_minima: number;
      tarifa_base: number;
      por_minuto: number;
      por_km: KmTramoLive[];
    },
    updatedBy: string,
  ) {
    return saveDraftFareTariff(data, updatedBy);
  },

  async proposeFromFuel(updatedBy: string, data: { force_basis?: boolean } = {}) {
    return proposeDraftFromFuel(updatedBy, data);
  },

  async apply(updatedBy: string, data: { force?: boolean; notes?: string } = {}) {
    const result = await applyDraftFareTariff(updatedBy, {
      force: data.force ?? false,
      notes: data.notes ?? null,
    });
    if (result.applied) {
      broadcastPlatformConfigUpdated({ reason: 'fare_tariffs' });
    }
    return result;
  },

  async getHistory() {
    return getFareTariffApplyHistory(50);
  },

  async preview(query: {
    distance_km: number;
    duration_minutes: number;
    source?: 'live' | 'draft';
  }) {
    return previewFareFromSource({
      distance_km: Number(query.distance_km),
      duration_minutes: Number(query.duration_minutes),
      source: query.source ?? 'live',
    });
  },
};
