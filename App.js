import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

const STORAGE_KEY = '@habit_tracker_habits_v3';
const LEGACY_V2_KEY = '@habit_tracker_habits_v2';
const LEGACY_V1_KEY = '@habit_tracker_habits_v1';
const REMINDER_CHANNEL_ID = 'habit-reminders';
const DAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TIME_PRESETS = [
  { label: '8:00 AM', hour: 8, minute: 0 },
  { label: '12:30 PM', hour: 12, minute: 30 },
  { label: '8:00 PM', hour: 20, minute: 0 },
];

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  // Safe fallback if notification handler isn't available
}

function toDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatReadableToday(date = new Date()) {
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function parseDateKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function addDays(dateKey, deltaDays) {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + deltaDays);
  return toDateKey(d);
}

function diffCalendarDays(earlierKey, laterKey) {
  const a = parseDateKey(earlierKey);
  const b = parseDateKey(laterKey);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / (1000 * 60 * 60 * 24));
}

function formatTime12h(hour = 20, minute = 0) {
  const safeHour = ((hour % 24) + 24) % 24;
  const safeMinute = ((minute % 60) + 60) % 60;
  const period = safeHour >= 12 ? 'PM' : 'AM';
  const twelveHour = safeHour % 12 === 0 ? 12 : safeHour % 12;
  return `${twelveHour}:${String(safeMinute).padStart(2, '0')} ${period}`;
}

function calculateStreakStats(completedDates = [], todayKey = toDateKey()) {
  const uniqueSorted = Array.from(new Set(completedDates)).sort();
  if (uniqueSorted.length === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  let bestStreak = 1;
  let runningStreak = 1;

  for (let i = 1; i < uniqueSorted.length; i++) {
    if (diffCalendarDays(uniqueSorted[i - 1], uniqueSorted[i]) === 1) {
      runningStreak += 1;
      if (runningStreak > bestStreak) {
        bestStreak = runningStreak;
      }
    } else {
      runningStreak = 1;
    }
  }

  const latestKey = uniqueSorted[uniqueSorted.length - 1];
  const gapFromToday = diffCalendarDays(latestKey, todayKey);

  let currentStreak = 0;
  if (gapFromToday === 0 || gapFromToday === 1) {
    currentStreak = 1;
    for (let i = uniqueSorted.length - 1; i > 0; i--) {
      if (diffCalendarDays(uniqueSorted[i - 1], uniqueSorted[i]) === 1) {
        currentStreak += 1;
      } else {
        break;
      }
    }
  }

  return { currentStreak, bestStreak };
}

function getMondayToSundayKeys(referenceDate = new Date()) {
  const d = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const dayOfWeek = d.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  d.setDate(d.getDate() + diffToMonday);
  const mondayKey = toDateKey(d);

  return DAYS_SHORT.map((label, idx) => ({
    label,
    dateKey: addDays(mondayKey, idx),
  }));
}

function normalizeHabit(raw, index, todayKey) {
  const completedDates = Array.isArray(raw.completedDates)
    ? raw.completedDates
    : raw.completedToday
    ? [todayKey]
    : [];

  return {
    id: String(raw.id ?? index + 1),
    title: String(raw.title ?? 'Habit'),
    completedDates,
    reminderEnabled: Boolean(raw.reminderEnabled),
    reminderHour:
      typeof raw.reminderHour === 'number' ? raw.reminderHour : 20,
    reminderMinute:
      typeof raw.reminderMinute === 'number' ? raw.reminderMinute : 0,
    notificationId: raw.notificationId ?? null,
    editingReminder: false,
  };
}

export default function App() {
  const now = new Date();
  const todayKey = toDateKey(now);
  const readableToday = formatReadableToday(now);

  const [habits, setHabits] = useState(() => [
    normalizeHabit(
      {
        id: '1',
        title: 'Reading',
        completedDates: [todayKey],
        reminderEnabled: false,
        reminderHour: 21,
        reminderMinute: 0,
      },
      0,
      todayKey
    ),
    normalizeHabit(
      {
        id: '2',
        title: 'Exercise',
        completedDates: [],
        reminderEnabled: false,
        reminderHour: 7,
        reminderMinute: 30,
      },
      1,
      todayKey
    ),
  ]);
  const [newHabitText, setNewHabitText] = useState('');
  const [isLoaded, setIsLoaded] = useState(false);
  const [permissionNotice, setPermissionNotice] = useState('');

  useEffect(() => {
    (async () => {
      try {
        for (const key of [STORAGE_KEY, LEGACY_V2_KEY, LEGACY_V1_KEY]) {
          const raw = await AsyncStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              setHabits(
                parsed.map((item, idx) => normalizeHabit(item, idx, todayKey))
              );
              break;
            }
          }
        }
      } catch (err) {
        console.warn('Failed to load habits:', err);
      } finally {
        setIsLoaded(true);
      }
    })();
  }, [todayKey]);

  useEffect(() => {
    if (!isLoaded) return;
    const serializable = habits.map(({ editingReminder, ...rest }) => rest);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(serializable)).catch((err) =>
      console.warn('Failed to save habits:', err)
    );
  }, [habits, isLoaded]);

  const ensureNotificationPermission = useCallback(async () => {
    if (Platform.OS === 'web') {
      setPermissionNotice(
        'Browser preview does not support native mobile notifications—test on Expo Go or a device.'
      );
      return false;
    }

    try {
      if (
        Platform.OS === 'android' &&
        typeof Notifications.setNotificationChannelAsync === 'function'
      ) {
        try {
          await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
            name: 'Daily Habit Reminders',
            importance: Notifications.AndroidImportance.DEFAULT,
          });
        } catch (_) {
          // Ignore if channel manager is unavailable
        }
      }

      const existing = await Notifications.getPermissionsAsync();
      let finalStatus = existing.status;

      if (finalStatus !== 'granted') {
        const requested = await Notifications.requestPermissionsAsync();
        finalStatus = requested.status;
      }

      if (finalStatus !== 'granted') {
        setPermissionNotice(
          'Notification permission was not granted. Enable notifications in device settings to get reminders.'
        );
        return false;
      }

      setPermissionNotice('');
      return true;
    } catch (err) {
      setPermissionNotice(
        'Notifications are unavailable in this app build. Restart Expo Go or rebuild if needed.'
      );
      return false;
    }
  }, []);

  const cancelExistingNotification = useCallback(async (notificationId) => {
    if (!notificationId || Platform.OS === 'web') return;
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch (err) {
      console.warn('Could not cancel reminder:', err);
    }
  }, []);

  const scheduleDailyReminder = useCallback(
    async (title, hour, minute, previousNotificationId = null) => {
      await cancelExistingNotification(previousNotificationId);
      if (Platform.OS === 'web') return null;

      try {
        const trigger =
          Platform.OS === 'android'
            ? {
                type: Notifications.SchedulableTriggerInputTypes.DAILY,
                hour,
                minute,
                channelId: REMINDER_CHANNEL_ID,
              }
            : {
                type: Notifications.SchedulableTriggerInputTypes.DAILY,
                hour,
                minute,
              };

        return await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Habit Reminder',
            body: `Time for "${title}" — keep your streak going!`,
            data: { habitTitle: title },
          },
          trigger,
        });
      } catch (err) {
        setPermissionNotice(
          'Could not schedule reminder in this build. Restart Expo Go or rebuild if needed.'
        );
        return null;
      }
    },
    [cancelExistingNotification]
  );

  const handleAddHabit = () => {
    const trimmed = newHabitText.trim();
    if (!trimmed) return;

    setHabits((prev) => [
      ...prev,
      normalizeHabit(
        {
          id: Date.now().toString(),
          title: trimmed,
          completedDates: [],
          reminderEnabled: false,
          reminderHour: 20,
          reminderMinute: 0,
        },
        prev.length,
        todayKey
      ),
    ]);
    setNewHabitText('');
  };

  const handleToggleHabit = (id) => {
    setHabits((prev) =>
      prev.map((habit) => {
        if (habit.id !== id) return habit;
        const alreadyDoneToday = habit.completedDates.includes(todayKey);
        const updatedDates = alreadyDoneToday
          ? habit.completedDates.filter((d) => d !== todayKey)
          : [...habit.completedDates, todayKey];
        return { ...habit, completedDates: updatedDates };
      })
    );
  };

  const handleResetToday = () => {
    setHabits((prev) =>
      prev.map((habit) => ({
        ...habit,
        completedDates: habit.completedDates.filter((d) => d !== todayKey),
      }))
    );
  };

  const handleDeleteHabit = async (habit) => {
    await cancelExistingNotification(habit.notificationId);
    setHabits((prev) => prev.filter((item) => item.id !== habit.id));
  };

  const handleToggleReminder = async (habit) => {
    if (habit.reminderEnabled) {
      await cancelExistingNotification(habit.notificationId);
      setHabits((prev) =>
        prev.map((item) =>
          item.id === habit.id
            ? {
                ...item,
                reminderEnabled: false,
                notificationId: null,
                editingReminder: false,
              }
            : item
        )
      );
      return;
    }

    const granted = await ensureNotificationPermission();
    if (!granted) return;

    const notifId = await scheduleDailyReminder(
      habit.title,
      habit.reminderHour,
      habit.reminderMinute,
      habit.notificationId
    );
    if (!notifId) return;

    setHabits((prev) =>
      prev.map((item) =>
        item.id === habit.id
          ? {
              ...item,
              reminderEnabled: true,
              notificationId: notifId,
            }
          : item
      )
    );
  };

  const handleUpdateReminderTime = async (habit, nextHour, nextMinute) => {
    const cleanHour = ((nextHour % 24) + 24) % 24;
    const cleanMinute = ((nextMinute % 60) + 60) % 60;

    let notifId = habit.notificationId;
    if (habit.reminderEnabled) {
      const granted = await ensureNotificationPermission();
      if (!granted) return;
      notifId = await scheduleDailyReminder(
        habit.title,
        cleanHour,
        cleanMinute,
        habit.notificationId
      );
    }

    setHabits((prev) =>
      prev.map((item) =>
        item.id === habit.id
          ? {
              ...item,
              reminderHour: cleanHour,
              reminderMinute: cleanMinute,
              notificationId: notifId,
            }
          : item
      )
    );
  };

  const handleToggleTimeEditor = (id) => {
    setHabits((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, editingReminder: !item.editingReminder }
          : item
      )
    );
  };

  const weekDays = useMemo(() => getMondayToSundayKeys(new Date()), [todayKey]);

  const weeklyStats = useMemo(() => {
    const countsPerDay = weekDays.map(({ label, dateKey }) => {
      const count = habits.reduce(
        (sum, habit) => sum + (habit.completedDates.includes(dateKey) ? 1 : 0),
        0
      );
      return { label, dateKey, count };
    });

    const totalCompletions = countsPerDay.reduce((sum, d) => sum + d.count, 0);
    const maxPossible = Math.max(habits.length * 7, 1);
    const completionPct =
      habits.length === 0 ? 0 : Math.round((totalCompletions / maxPossible) * 100);
    const maxDayCount = Math.max(...countsPerDay.map((d) => d.count), 1);

    const completedTodayCount = habits.reduce(
      (sum, habit) => sum + (habit.completedDates.includes(todayKey) ? 1 : 0),
      0
    );

    return {
      countsPerDay,
      totalCompletions,
      completionPct,
      maxDayCount,
      completedTodayCount,
    };
  }, [habits, weekDays, todayKey]);

  const allDoneToday =
    habits.length > 0 && weeklyStats.completedTodayCount === habits.length;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F6F5FB" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.pageTitle}>Habit Tracker</Text>
              <Text style={styles.dateSubtitle}>{readableToday}</Text>
            </View>
            <View style={styles.todayPill}>
              <Text style={styles.todayPillText}>
                Today: {weeklyStats.completedTodayCount}/{habits.length}
              </Text>
            </View>
          </View>

          {permissionNotice ? (
            <View style={styles.noticeBanner}>
              <Text style={styles.noticeText}>{permissionNotice}</Text>
            </View>
          ) : null}

          <View style={styles.statsCard}>
            <View style={styles.statsTopRow}>
              <View>
                <Text style={styles.bigPercent}>{weeklyStats.completionPct}%</Text>
                <Text style={styles.statsSubtitle}>Weekly completion</Text>
              </View>
              <View style={styles.completionsBadge}>
                <Text style={styles.completionsLabel}>
                  {weeklyStats.totalCompletions}{' '}
                  {weeklyStats.totalCompletions === 1
                    ? 'completion'
                    : 'completions'}
                </Text>
              </View>
            </View>

            <View style={styles.chartRow}>
              {weeklyStats.countsPerDay.map((day) => {
                const fillRatio =
                  day.count > 0
                    ? Math.max(day.count / weeklyStats.maxDayCount, 0.25)
                    : 0;
                const isToday = day.dateKey === todayKey;

                return (
                  <View key={day.dateKey} style={styles.barColumn}>
                    <Text style={styles.barCountText}>
                      {day.count > 0 ? day.count : ''}
                    </Text>
                    <View
                      style={[
                        styles.barTrack,
                        isToday && styles.barTrackToday,
                      ]}
                    >
                      {fillRatio > 0 && (
                        <View
                          style={[
                            styles.barFill,
                            { height: `${Math.round(fillRatio * 100)}%` },
                          ]}
                        />
                      )}
                    </View>
                    <Text
                      style={[styles.dayLabel, isToday && styles.dayLabelToday]}
                    >
                      {day.label}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text style={styles.statsFootnote}>
              Completion is calculated across your current habits.
            </Text>
          </View>

          <Text style={styles.sectionTitle}>Add a new habit</Text>
          <View style={styles.addRow}>
            <TextInput
              style={styles.input}
              placeholder="Enter your habit..."
              placeholderTextColor="#9A96AE"
              value={newHabitText}
              onChangeText={setNewHabitText}
              onSubmitEditing={handleAddHabit}
              returnKeyType="done"
            />
            <TouchableOpacity
              style={styles.addButton}
              onPress={handleAddHabit}
              activeOpacity={0.85}
            >
              <Text style={styles.addButtonText}>+</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.habitsHeaderRow}>
            <Text style={styles.sectionTitle}>Your daily habits</Text>
            {weeklyStats.completedTodayCount > 0 && (
              <TouchableOpacity onPress={handleResetToday} activeOpacity={0.75}>
                <Text style={styles.resetTodayText}>Reset today</Text>
              </TouchableOpacity>
            )}
          </View>

          {allDoneToday && (
            <View style={styles.celebrationBanner}>
              <Text style={styles.celebrationText}>
                All habits completed for today — great consistency!
              </Text>
            </View>
          )}

          {habits.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No habits yet</Text>
              <Text style={styles.emptySubtitle}>
                Add your first daily habit above to start tracking streaks.
              </Text>
            </View>
          ) : (
            habits.map((habit) => {
              const isCompletedToday = habit.completedDates.includes(todayKey);
              const { currentStreak, bestStreak } = calculateStreakStats(
                habit.completedDates,
                todayKey
              );
              const formattedReminder = formatTime12h(
                habit.reminderHour,
                habit.reminderMinute
              );

              return (
                <View key={habit.id} style={styles.habitCard}>
                  <View style={styles.habitTopRow}>
                    <TouchableOpacity
                      style={styles.habitMain}
                      onPress={() => handleToggleHabit(habit.id)}
                      activeOpacity={0.75}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          isCompletedToday && styles.checkboxChecked,
                        ]}
                      >
                        {isCompletedToday && (
                          <Text style={styles.checkmark}>✓</Text>
                        )}
                      </View>

                      <View style={styles.habitTextGroup}>
                        <View style={styles.habitTitleRow}>
                          <Text style={styles.habitTitle}>{habit.title}</Text>
                          <View style={styles.streakBadge}>
                            <Text style={styles.streakText}>
                              🔥 {currentStreak}d • Best {bestStreak}d
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.habitStatus}>
                          {isCompletedToday ? 'Completed today!' : 'Keep going!'}
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => handleDeleteHabit(habit)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Text style={styles.deleteText}>✕</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.reminderBar}>
                    <TouchableOpacity
                      style={[
                        styles.reminderPill,
                        habit.reminderEnabled && styles.reminderPillActive,
                      ]}
                      onPress={() => handleToggleReminder(habit)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.reminderPillText,
                          habit.reminderEnabled &&
                            styles.reminderPillTextActive,
                        ]}
                      >
                        {habit.reminderEnabled
                          ? `🔔 Daily at ${formattedReminder}`
                          : `🔕 Reminder off (${formattedReminder})`}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.editTimeButton}
                      onPress={() => handleToggleTimeEditor(habit.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.editTimeText}>
                        {habit.editingReminder ? 'Done' : 'Change time'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {habit.editingReminder && (
                    <View style={styles.timePickerBox}>
                      <View style={styles.stepperRow}>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() =>
                            handleUpdateReminderTime(
                              habit,
                              habit.reminderHour - 1,
                              habit.reminderMinute
                            )
                          }
                        >
                          <Text style={styles.stepBtnText}>-1 hr</Text>
                        </TouchableOpacity>
                        <Text style={styles.currentTimePreview}>
                          {formattedReminder}
                        </Text>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() =>
                            handleUpdateReminderTime(
                              habit,
                              habit.reminderHour + 1,
                              habit.reminderMinute
                            )
                          }
                        >
                          <Text style={styles.stepBtnText}>+1 hr</Text>
                        </TouchableOpacity>
                      </View>

                      <View style={styles.minuteRow}>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() =>
                            handleUpdateReminderTime(
                              habit,
                              habit.reminderHour,
                              habit.reminderMinute - 15
                            )
                          }
                        >
                          <Text style={styles.stepBtnText}>-15m</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() =>
                            handleUpdateReminderTime(
                              habit,
                              habit.reminderHour,
                              habit.reminderMinute + 15
                            )
                          }
                        >
                          <Text style={styles.stepBtnText}>+15m</Text>
                        </TouchableOpacity>
                      </View>

                      <View style={styles.presetRow}>
                        {TIME_PRESETS.map((preset) => (
                          <TouchableOpacity
                            key={preset.label}
                            style={styles.presetChip}
                            onPress={() =>
                              handleUpdateReminderTime(
                                habit,
                                preset.hour,
                                preset.minute
                              )
                            }
                          >
                            <Text style={styles.presetText}>{preset.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              );
            })
          )}

          <Text style={styles.footerText}>
            Made with ❤️ • One day at a time
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: '#F6F5FB',
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight || 12 : 0,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 36,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingRight: 28,
  },
  pageTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1E1B2E',
  },
  dateSubtitle: {
    fontSize: 14,
    color: '#7A768E',
    marginTop: 2,
    fontWeight: '500',
  },
  todayPill: {
    backgroundColor: '#EAE2FF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  todayPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#5728D6',
  },
  noticeBanner: {
    backgroundColor: '#FFF4E5',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#F6D5A8',
  },
  noticeText: {
    color: '#7A4900',
    fontSize: 13,
  },
  statsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    marginBottom: 24,
    shadowColor: '#2B1E5A',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  statsTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  bigPercent: {
    fontSize: 36,
    fontWeight: '800',
    color: '#6C3CE9',
  },
  statsSubtitle: {
    fontSize: 14,
    color: '#6E6A80',
    marginTop: 2,
  },
  completionsBadge: {
    backgroundColor: '#F6F5FB',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  completionsLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#5E5A72',
  },
  chartRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 16,
  },
  barColumn: {
    alignItems: 'center',
    flex: 1,
  },
  barCountText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6C3CE9',
    height: 18,
    marginBottom: 4,
  },
  barTrack: {
    width: 34,
    height: 110,
    borderRadius: 10,
    backgroundColor: '#EFEBFB',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barTrackToday: {
    borderWidth: 1.5,
    borderColor: '#B89FF8',
  },
  barFill: {
    width: '100%',
    backgroundColor: '#6C3CE9',
    borderRadius: 10,
  },
  dayLabel: {
    marginTop: 8,
    fontSize: 13,
    color: '#7A768E',
    fontWeight: '500',
  },
  dayLabelToday: {
    color: '#6C3CE9',
    fontWeight: '800',
  },
  statsFootnote: {
    fontSize: 13,
    color: '#8D89A0',
    textAlign: 'center',
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#1E1B2E',
    marginBottom: 12,
  },
  habitsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resetTodayText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6C3CE9',
    marginBottom: 12,
  },
  celebrationBanner: {
    backgroundColor: '#EFE9FF',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#D5C5FC',
  },
  celebrationText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4F23C7',
    textAlign: 'center',
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    gap: 12,
  },
  input: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#1E1B2E',
    borderWidth: 1,
    borderColor: '#E6E3F2',
  },
  addButton: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#6C3CE9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '600',
    lineHeight: 28,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E1B2E',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#7A768E',
    textAlign: 'center',
  },
  habitCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#2B1E5A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  habitTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  habitMain: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#C9C4DC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  checkboxChecked: {
    backgroundColor: '#6C3CE9',
    borderColor: '#6C3CE9',
  },
  checkmark: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  habitTextGroup: {
    flex: 1,
  },
  habitTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  habitTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1E1B2E',
  },
  streakBadge: {
    backgroundColor: '#F3EEFF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6C3CE9',
  },
  habitStatus: {
    fontSize: 14,
    color: '#7A768E',
    marginTop: 3,
  },
  deleteButton: {
    paddingLeft: 12,
  },
  deleteText: {
    fontSize: 18,
    color: '#9A96AE',
    fontWeight: '500',
  },
  reminderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1EFF8',
    gap: 8,
  },
  reminderPill: {
    backgroundColor: '#F4F2FA',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  reminderPillActive: {
    backgroundColor: '#EAE2FF',
  },
  reminderPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6E6A80',
  },
  reminderPillTextActive: {
    color: '#5728D6',
  },
  editTimeButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  editTimeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6C3CE9',
  },
  timePickerBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FAF9FE',
    borderWidth: 1,
    borderColor: '#ECE8F7',
    gap: 10,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  minuteRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  stepBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD7F0',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stepBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E1B2E',
  },
  currentTimePreview: {
    fontSize: 15,
    fontWeight: '700',
    color: '#6C3CE9',
  },
  presetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    backgroundColor: '#F3EEFF',
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  presetText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6C3CE9',
  },
  footerText: {
    textAlign: 'center',
    color: '#8D89A0',
    fontSize: 13,
    marginTop: 14,
  },
});