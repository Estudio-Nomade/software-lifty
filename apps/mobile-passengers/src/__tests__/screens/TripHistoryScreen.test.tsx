jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    Ionicons: (props: { name?: string; accessibilityLabel?: string }) =>
      React.createElement(Text, {
        accessibilityLabel: props.accessibilityLabel ?? props.name ?? 'icon',
      }),
  };
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { getRideHistory } from '../../api/passenger';
import { TripHistoryScreen } from '../../screens/TripHistoryScreen';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('../../hooks/useAppNavigation', () => ({
  useAppNavigation: () => ({ navigate: mockNavigate, replace: jest.fn(), goBack: mockGoBack }),
}));

jest.mock('../../hooks/useTabBarScrollVisibility', () => ({
  useTabBarScrollVisibility: () => ({ visible: true, onScroll: jest.fn() }),
}));

jest.mock('../../components/BottomTabBar', () => ({
  BottomTabBar: () => null,
}));

jest.mock('../../api/passenger', () => ({
  getRideHistory: jest.fn(),
}));

const mockGetRideHistory = getRideHistory as unknown as jest.Mock;

async function renderHistory() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TripHistoryScreen />
    </QueryClientProvider>,
  );
}

describe('TripHistoryScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('empty state shows copy and CTA to Home', async () => {
    mockGetRideHistory.mockResolvedValueOnce([]);

    const { getByText, getByLabelText } = await renderHistory();

    await waitFor(() => {
      expect(getByText('Sin viajes aún')).toBeTruthy();
    });
    expect(getByText(/aparecer acá después del primero/i)).toBeTruthy();

    fireEvent.press(getByLabelText('Pedir un viaje'));
    expect(mockNavigate).toHaveBeenCalledWith('Home');
  });

  test('completed trip renders address, fare and soft status', async () => {
    mockGetRideHistory.mockResolvedValueOnce([
      {
        id: 't1',
        passenger_id: 'p1',
        status: 'completed',
        origin_lat: -31.9,
        origin_lng: -65.1,
        dest_lat: -31.95,
        dest_lng: -65.15,
        origin_address: 'San Martín 100, Villa Dolores',
        dest_address: 'Belgrano 50, Villa Dolores',
        total_fare: 3500,
        driver_name: 'Ana',
        created_at: '2026-12-01T15:30:00.000Z',
        updated_at: '2026-12-01T16:00:00.000Z',
      },
    ]);

    const { getByText } = await renderHistory();

    await waitFor(() => {
      expect(getByText('Completado')).toBeTruthy();
    });
    expect(getByText('San Martín 100')).toBeTruthy();
    expect(getByText('Belgrano 50')).toBeTruthy();
    expect(getByText('Ana')).toBeTruthy();
  });

  test('pre_asignacion cancel is Búsqueda cancelada not Cancelado', async () => {
    mockGetRideHistory.mockResolvedValueOnce([
      {
        id: 't2',
        passenger_id: 'p1',
        status: 'cancelled',
        cancel_stage: 'pre_asignacion',
        origin_lat: -31.9,
        origin_lng: -65.1,
        dest_lat: -31.95,
        dest_lng: -65.15,
        origin_address: 'A',
        dest_address: 'B',
        created_at: '2026-12-02T12:00:00.000Z',
        updated_at: '2026-12-02T12:05:00.000Z',
      },
    ]);

    const { getByText, queryByText } = await renderHistory();

    await waitFor(() => {
      expect(getByText('Búsqueda cancelada')).toBeTruthy();
    });
    expect(queryByText('Cancelado')).toBeNull();
  });
});