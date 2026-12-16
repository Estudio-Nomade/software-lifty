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

jest.mock('../../hooks/useAppNavigation', () => ({
  useAppNavigation: () => ({ navigate: jest.fn(), replace: jest.fn() }),
}));

jest.mock('../../store/authStore', () => ({
  useAuthStore: (sel: (s: { fullName: string | null; email: string | null }) => unknown) =>
    sel({ fullName: 'Ana Pérez', email: 'ana@test.com' }),
}));

jest.mock('../../store/notificationsStore', () => ({
  useNotificationsStore: (sel: (s: { unreadCount: number }) => unknown) => sel({ unreadCount: 0 }),
}));

import { render } from '@testing-library/react-native';
import React from 'react';
import { HomeHeader } from '../../components/HomeHeader';

describe('HomeHeader headline', () => {
  test('first-trip copy when hasCompletedTrip is false', async () => {
    const { getByText, queryByText } = await render(<HomeHeader hasCompletedTrip={false} />);
    expect(getByText('Tu próximo viaje')).toBeTruthy();
    expect(queryByText('Listo para el próximo')).toBeNull();
  });

  test('first-trip copy when hasCompletedTrip is null/loading', async () => {
    const { getByText } = await render(<HomeHeader hasCompletedTrip={null} />);
    expect(getByText('Tu próximo viaje')).toBeTruthy();
  });

  test('post-first-trip copy when hasCompletedTrip is true', async () => {
    const { getByText, queryByText } = await render(<HomeHeader hasCompletedTrip={true} />);
    expect(getByText('Listo para el próximo')).toBeTruthy();
    expect(queryByText('Tu próximo viaje')).toBeNull();
  });
});
