import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

export type TimelineStepState = 'done' | 'current' | 'upcoming';

export interface StatusTimelineStep {
  id: string;
  label: string;
  detail?: string;
  state: TimelineStepState;
}

interface StatusTimelineProps {
  steps: StatusTimelineStep[];
}

/** Vertical trip status timeline — only render steps with real data. */
export function StatusTimeline({ steps }: StatusTimelineProps) {
  if (steps.length === 0) return null;

  return (
    <View style={styles.wrap} accessibilityRole="summary">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        const active = step.state === 'current' || step.state === 'done';
        return (
          <View key={step.id} style={styles.row}>
            <View style={styles.rail}>
              <View
                style={[
                  styles.dot,
                  step.state === 'done' && styles.dotDone,
                  step.state === 'current' && styles.dotCurrent,
                  step.state === 'upcoming' && styles.dotUpcoming,
                ]}
              />
              {!isLast ? <View style={[styles.line, active && styles.lineActive]} /> : null}
            </View>
            <View style={[styles.content, isLast && styles.contentLast]}>
              <Text
                style={[
                  styles.label,
                  step.state === 'upcoming' && styles.labelMuted,
                  step.state === 'current' && styles.labelCurrent,
                ]}
              >
                {step.label}
              </Text>
              {step.detail ? (
                <Text style={[styles.detail, step.state === 'upcoming' && styles.labelMuted]}>
                  {step.detail}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 44,
  },
  rail: {
    width: 24,
    alignItems: 'center',
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
    borderWidth: 2,
  },
  dotDone: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  dotCurrent: {
    backgroundColor: theme.colors.white,
    borderColor: theme.colors.primary,
  },
  dotUpcoming: {
    backgroundColor: theme.colors.surfaceMuted,
    borderColor: theme.colors.borderStrong,
  },
  line: {
    flex: 1,
    width: 2,
    marginTop: 4,
    marginBottom: 2,
    backgroundColor: theme.colors.borderStrong,
  },
  lineActive: {
    backgroundColor: theme.colors.primaryMuted,
  },
  content: {
    flex: 1,
    paddingLeft: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
  },
  contentLast: {
    paddingBottom: 0,
  },
  label: {
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.deepBlue,
  },
  labelCurrent: {
    color: theme.colors.primary,
  },
  labelMuted: {
    color: theme.colors.mediumGray,
    fontFamily: theme.fontFamily.medium,
  },
  detail: {
    marginTop: 2,
    fontSize: theme.fontSize.xs,
    fontFamily: theme.fontFamily.regular,
    color: theme.colors.mediumGray,
  },
});
