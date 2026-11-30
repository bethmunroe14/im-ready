import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

type FoundingMemberKind = 'planned-provider' | 'persona-preset';

type TaskPriority = 'low' | 'medium' | 'high';
type TaskRepeat = 'none' | 'daily' | 'weekly';

type Subtask = { id: string; title: string; done: boolean };

type Task = {
  id: string;
  title: string;
  done: boolean;
  priority: TaskPriority;
  dueDate: string | null;
  category: string;
  notes: string;
  subtasks: Subtask[];
  repeat: TaskRepeat;
  createdAt: string;
};

type FoundingMember = {
  id: string;
  name: string;
  role: string;
  personality: string;
  department: string;
  kind: FoundingMemberKind;
};

const FOUNDING_MEMBERS: FoundingMember[] = [
  {
    id: 'council-nova',
    name: 'Nova',
    role: 'Lead assistant',
    personality: 'Warm, clear and encouraging',
    department: 'Planning',
    kind: 'planned-provider',
  },
  {
    id: 'council-muse',
    name: 'Missy',
    role: 'Thoughtful assistant',
    personality: 'Calm, careful and helpful',
    department: 'Reflection',
    kind: 'planned-provider',
  },
  {
    id: 'council-atlas',
    name: 'Atlas',
    role: 'Steady guide',
    personality: 'Grounded, practical and reassuring',
    department: 'Routines',
    kind: 'persona-preset',
  },
  {
    id: 'council-lyra',
    name: 'Lyra',
    role: 'Creative companion',
    personality: 'Bright, curious and imaginative',
    department: 'Creativity',
    kind: 'persona-preset',
  },
];

// H1 (founder-decided Nov 25, Nova-confirmed): the persisted Council identity is the
// stable member id (e.g. 'council-muse'). The display name ('Missy') is never persisted,
// so future renames cannot invalidate a saved selection. Legacy saved display names
// ('Muse', 'Nova', 'Atlas', 'Lyra') resolve to their stable id on load.
const LEGACY_COUNCIL_NAME_TO_ID: Record<string, string> = {
  Nova: 'council-nova',
  Muse: 'council-muse',
  Atlas: 'council-atlas',
  Lyra: 'council-lyra',
};

const councilMemberById = (id: string): FoundingMember | undefined =>
  FOUNDING_MEMBERS.find((member) => member.id === id);

const councilDisplayName = (id: string): string =>
  councilMemberById(id)?.name ?? id;

const PROVIDERS: { name: string; status: 'Planned' }[] = [
  { name: 'ChatGPT', status: 'Planned' },
  { name: 'Muse', status: 'Planned' },
  { name: 'Meta AI', status: 'Planned' },
  { name: 'Grok', status: 'Planned' },
  { name: 'Gemini', status: 'Planned' },
  { name: 'Claude', status: 'Planned' },
  { name: 'Copilot', status: 'Planned' },
  { name: 'Perplexity', status: 'Planned' },
  { name: 'DeepSeek', status: 'Planned' },
  { name: 'Mistral', status: 'Planned' },
  { name: 'Llama', status: 'Planned' },
];

const C = {
  teal: '#0ABAB5',
  navy: '#101B35',
  white: '#FFFFFF',
  silver: '#DCE3EA',
  muted: '#718096',
  pale: '#EAF9F8',
  background: '#F5F8FA',
  line: '#E6ECF1',
};

const TASKS_STORAGE_KEY = 'im-ready-tasks';
const COUNCIL_SELECTION_STORAGE_KEY = 'im-ready-council-selection';
const STARTER_TASKS: Task[] = [
  {
    id: '1',
    title: 'Check today’s priorities',
    done: false,
    priority: 'medium',
    dueDate: null,
    category: 'General',
    notes: '',
    subtasks: [],
    repeat: 'none',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '2',
    title: 'Take a little time for yourself',
    done: false,
    priority: 'medium',
    dueDate: null,
    category: 'General',
    notes: '',
    subtasks: [],
    repeat: 'none',
    createdAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: '3',
    title: 'Review your goals',
    done: false,
    priority: 'medium',
    dueDate: null,
    category: 'General',
    notes: '',
    subtasks: [],
    repeat: 'none',
    createdAt: '2026-01-03T00:00:00.000Z',
  },
];

// ---------------------------------------------------------------------------
// Phase 3 Step 1 — pure task / Council helpers (exported for tests).
// ---------------------------------------------------------------------------

export const TASK_PRIORITIES: TaskPriority[] = ['low', 'medium', 'high'];
export const TASK_REPEATS: TaskRepeat[] = ['none', 'daily', 'weekly'];

export const isValidDueDate = (value: unknown): value is string => {
  if (typeof value !== 'string') {
    return false;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

export const normalizeSubtask = (value: unknown): Subtask | null => {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as { id: unknown; title: unknown; done: unknown };
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.title !== 'string' ||
    candidate.title.trim() === '' ||
    typeof candidate.done !== 'boolean'
  ) {
    return null;
  }
  return { id: candidate.id, title: candidate.title, done: candidate.done };
};

// Type-guard + normalizer (Safeguard 1, extended for Step 1): strict on
// id/title/done, defaults for every optional field. Old-format tasks
// (id/title/done only) load with defaults — nothing is dropped for missing
// optional fields. Returns null only when a strict field fails.
export const normalizeTask = (value: unknown): Task | null => {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as {
    id: unknown;
    title: unknown;
    done: unknown;
    priority: unknown;
    dueDate: unknown;
    category: unknown;
    notes: unknown;
    subtasks: unknown;
    repeat: unknown;
    createdAt: unknown;
  };
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.title !== 'string' ||
    candidate.title.trim() === '' ||
    typeof candidate.done !== 'boolean'
  ) {
    return null;
  }
  const priority: TaskPriority =
    candidate.priority === 'low' ||
    candidate.priority === 'medium' ||
    candidate.priority === 'high'
      ? candidate.priority
      : 'medium';
  const dueDate = isValidDueDate(candidate.dueDate) ? candidate.dueDate : null;
  const category =
    typeof candidate.category === 'string' && candidate.category.trim() !== ''
      ? candidate.category
      : 'General';
  const notes = typeof candidate.notes === 'string' ? candidate.notes : '';
  const subtasks = Array.isArray(candidate.subtasks)
    ? candidate.subtasks
        .map((subtask) => normalizeSubtask(subtask))
        .filter((subtask): subtask is Subtask => subtask !== null)
    : [];
  const repeat: TaskRepeat =
    candidate.repeat === 'daily' || candidate.repeat === 'weekly'
      ? candidate.repeat
      : 'none';
  const createdAt =
    typeof candidate.createdAt === 'string' &&
    !Number.isNaN(Date.parse(candidate.createdAt))
      ? candidate.createdAt
      : new Date().toISOString();
  return {
    id: candidate.id,
    title: candidate.title,
    done: candidate.done,
    priority,
    dueDate,
    category,
    notes,
    subtasks,
    repeat,
    createdAt,
  };
};

export type TasksLoadOutcome = 'empty' | 'ok' | 'normalized' | 'failed';

export type TasksLoadResult = {
  outcome: TasksLoadOutcome;
  // null means "keep the tasks already in memory" (no stored value to apply).
  tasks: Task[] | null;
  dropped: number;
};

// T7 task loader decision (Path 3 Option B, founder-decided Nov 25):
// - 'empty': nothing stored — keep in-memory tasks, no resave needed.
// - 'ok': every stored record valid — load as-is.
// - 'normalized': array with some invalid records — keep the valid ones, drop
//   the invalid ones; the caller resaves the normalized subset and notifies.
// - 'failed': malformed JSON or non-array — show starters in memory, enter
//   protected recovery (no resave; the save guard blocks while the flag is set).
export const resolveLoadedTasks = (saved: string | null): TasksLoadResult => {
  if (saved === null) {
    return { outcome: 'empty', tasks: null, dropped: 0 };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch (error) {
    console.warn('Unable to parse saved tasks; using starter tasks.', error);
    return { outcome: 'failed', tasks: STARTER_TASKS, dropped: 0 };
  }
  if (!Array.isArray(parsed)) {
    console.warn('Saved tasks were malformed; using starter tasks.');
    return { outcome: 'failed', tasks: STARTER_TASKS, dropped: 0 };
  }
  const validTasks = parsed
    .map((task) => normalizeTask(task))
    .filter((task): task is Task => task !== null);
  const dropped = parsed.length - validTasks.length;
  if (dropped > 0) {
    console.warn(`Dropped ${dropped} invalid saved task(s); kept ${validTasks.length}.`);
  }
  return {
    outcome: dropped > 0 ? 'normalized' : 'ok',
    tasks: validTasks,
    dropped,
  };
};

export type CouncilLoadOutcome = 'empty' | 'ok' | 'normalized' | 'failed';

export type CouncilLoadResult = {
  outcome: CouncilLoadOutcome;
  // null means "keep the selection already in memory".
  ids: string[] | null;
  dropped: number;
  migrated: boolean;
};

// T7 Council loader decision (same Path 3 Option B shape as tasks):
// legacy display names resolve to stable ids (H1 migration); unknown entries
// are dropped; malformed JSON / non-array enters protected recovery.
export const resolveLoadedCouncilSelection = (
  saved: string | null,
): CouncilLoadResult => {
  if (saved === null) {
    return { outcome: 'empty', ids: null, dropped: 0, migrated: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch (error) {
    console.warn('Unable to parse saved Council selection.', error);
    return { outcome: 'failed', ids: [], dropped: 0, migrated: false };
  }
  if (!Array.isArray(parsed)) {
    console.warn('Saved Council selection was malformed.');
    return { outcome: 'failed', ids: [], dropped: 0, migrated: false };
  }
  const ids: string[] = [];
  let dropped = 0;
  let migrated = false;
  parsed.forEach((entry: unknown) => {
    if (typeof entry !== 'string') {
      dropped += 1;
      return;
    }
    if (councilMemberById(entry)) {
      ids.push(entry);
      return;
    }
    const mapped = LEGACY_COUNCIL_NAME_TO_ID[entry];
    if (mapped) {
      ids.push(mapped);
      migrated = true;
      return;
    }
    dropped += 1;
  });
  return {
    outcome: dropped > 0 || migrated ? 'normalized' : 'ok',
    ids,
    dropped,
    migrated,
  };
};

export const todayIso = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const addDaysIso = (isoDate: string, days: number): string => {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const PRIORITY_RANK: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };

// Shared sort (My Day AND the Home card): overdue first, then due date
// ascending (no date last), then priority high → medium → low, then oldest first.
export const sortTasks = (tasks: Task[], today: string): Task[] =>
  [...tasks].sort((a, b) => {
    const aOverdue = a.dueDate !== null && a.dueDate < today && !a.done;
    const bOverdue = b.dueDate !== null && b.dueDate < today && !b.done;
    if (aOverdue !== bOverdue) {
      return aOverdue ? -1 : 1;
    }
    if (a.dueDate !== b.dueDate) {
      if (a.dueDate === null) {
        return 1;
      }
      if (b.dueDate === null) {
        return -1;
      }
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) {
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    }
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });

export type TaskFilter = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed';

export const filterTasks = (
  tasks: Task[],
  search: string,
  filter: TaskFilter,
  category: string,
  today: string,
): Task[] => {
  const query = search.trim().toLowerCase();
  return tasks.filter((task) => {
    if (query !== '') {
      const haystack = `${task.title}\n${task.notes}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    if (category !== 'All categories' && task.category !== category) {
      return false;
    }
    switch (filter) {
      case 'today':
        return task.dueDate === today;
      case 'upcoming':
        return task.dueDate !== null && task.dueDate > today;
      case 'overdue':
        return task.dueDate !== null && task.dueDate < today && !task.done;
      case 'completed':
        return task.done;
      case 'all':
      default:
        return true;
    }
  });
};

export const isDuplicateTask = (
  tasks: Task[],
  title: string,
  dueDate: string | null,
  category: string,
): boolean => {
  const normalizedTitle = title.trim().toLowerCase();
  return tasks.some(
    (task) =>
      task.title.trim().toLowerCase() === normalizedTitle &&
      task.dueDate === dueDate &&
      task.category === category,
  );
};

export const newTaskId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const dueDateLabel = (dueDate: string | null, today: string): string | null => {
  if (dueDate === null) {
    return null;
  }
  if (dueDate === today) {
    return 'Today';
  }
  if (dueDate === addDaysIso(today, 1)) {
    return 'Tomorrow';
  }
  if (dueDate < today) {
    return 'Overdue';
  }
  return dueDate;
};

// Recovery-notice wording — PROPOSAL ONLY (Nova's draft, Nov 25). NOT
// founder-approved. Beth still needs to approve the wording; the mechanism
// (show a dismissible, non-blocking notice after normalization, or after a
// failed read) is implemented here, the words are not final.
export const TASKS_NORMALIZED_NOTICE =
  'Some saved tasks could not be read, so we kept the good ones and tidied up the rest.';
export const TASKS_READ_FAILED_NOTICE =
  'We could not read your saved tasks, so nothing was changed. Your starter list is showing for now.';
export const COUNCIL_NORMALIZED_NOTICE =
  'Some saved Council picks could not be read, so we kept the good ones and tidied up the rest.';
export const COUNCIL_READ_FAILED_NOTICE =
  'We could not read your saved Council picks, so nothing was changed.';

type Tab = 'Home' | 'My Day' | 'Goals' | 'Profile';
type Screen = 'home' | 'council';

export default function App() {
  const [tab, setTab] = useState<Tab>('Home');
  const [screen, setScreen] = useState<Screen>('home');
  const [opportunitiesOpen, setOpportunitiesOpen] = useState(false);
  const [tasks, setTasks] = useState(STARTER_TASKS);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [tasksLoadFailed, setTasksLoadFailed] = useState(false);
  const [tasksReloadNonce, setTasksReloadNonce] = useState(0);
  const [tasksNotice, setTasksNotice] = useState<string | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [councilSelectionLoaded, setCouncilSelectionLoaded] = useState(false);
  const [councilSelectionLoadFailed, setCouncilSelectionLoadFailed] = useState(false);
  const [councilReloadNonce, setCouncilReloadNonce] = useState(0);
  const [councilNotice, setCouncilNotice] = useState<string | null>(null);
  // My Day (Phase 3 Step 1) UI state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [taskMessage, setTaskMessage] = useState<string | null>(null);
  const [taskSearch, setTaskSearch] = useState('');
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [taskCategoryFilter, setTaskCategoryFilter] = useState('All categories');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<{
    id: string;
    title: string;
    notes: string;
    dueDate: string;
    category: string;
    priority: TaskPriority;
    repeat: TaskRepeat;
  } | null>(null);
  const [confirmingDeleteTask, setConfirmingDeleteTask] = useState<string | null>(null);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [meetingPaused, setMeetingPaused] = useState<boolean>(false);
  const [meetingEnded, setMeetingEnded] = useState<boolean>(false);
  const [mutedMembers, setMutedMembers] = useState<string[]>([]);
  const [dismissedMembers, setDismissedMembers] = useState<string[]>([]);
  const [redirectInstruction, setRedirectInstruction] = useState<string>('');
  const [redirectInput, setRedirectInput] = useState<string>('');
  const [queenMessage, setQueenMessage] = useState<string>('');
  const [confirmingDismiss, setConfirmingDismiss] = useState<string | null>(null);
  const [confirmingEnd, setConfirmingEnd] = useState<boolean>(false);
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [interruptedSpeaker, setInterruptedSpeaker] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;

    const loadTasks = async () => {
      try {
        const savedTasks = await AsyncStorage.getItem(TASKS_STORAGE_KEY);
        // Safeguard 3: isActive check immediately after the await.
        if (!isActive) {
          return;
        }
        const result = resolveLoadedTasks(savedTasks);
        if (result.outcome === 'failed') {
          // Protected recovery: starters in memory, failure flag set, so the
          // save effect cannot persist over the unreadable stored value.
          setTasks(STARTER_TASKS);
          setTasksLoadFailed(true);
          setTasksLoaded(true);
          setTasksNotice(TASKS_READ_FAILED_NOTICE);
          return;
        }
        if (result.tasks !== null) {
          setTasks(result.tasks);
        }
        // Only a successful (re-)read clears the failure flag (T7-10).
        setTasksLoadFailed(false);
        setTasksLoaded(true);
        // A clean (re-)read clears any stale failure notice; normalization
        // shows the (proposal-wording) notice instead.
        setTasksNotice(
          result.outcome === 'normalized' ? TASKS_NORMALIZED_NOTICE : null,
        );
      } catch (error) {
        if (!isActive) {
          return;
        }
        console.warn('Unable to load saved tasks.', error);
        setTasksLoadFailed(true);
        setTasksLoaded(true);
        setTasksNotice(TASKS_READ_FAILED_NOTICE);
      }
    };

    void loadTasks();

    return () => {
      isActive = false;
    };
  }, [tasksReloadNonce]);

  useEffect(() => {
    if (!tasksLoaded || tasksLoadFailed) {
      return;
    }

    const saveTasks = async () => {
      try {
        await AsyncStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
      } catch (error) {
        console.warn('Unable to save tasks.', error);
      }
    };

    void saveTasks();
  }, [tasks, tasksLoaded, tasksLoadFailed]);

  useEffect(() => {
    let isActive = true;

    const loadCouncilSelection = async () => {
      try {
        const savedSelection = await AsyncStorage.getItem(
          COUNCIL_SELECTION_STORAGE_KEY,
        );
        // Safeguard 3: isActive check immediately after the await.
        if (!isActive) {
          return;
        }
        const result = resolveLoadedCouncilSelection(savedSelection);
        if (result.outcome === 'failed') {
          // Protected recovery: empty selection in memory, failure flag set,
          // so the save effect cannot persist over the unreadable value.
          setSelectedMemberIds([]);
          setCouncilSelectionLoadFailed(true);
          setCouncilSelectionLoaded(true);
          setCouncilNotice(COUNCIL_READ_FAILED_NOTICE);
          return;
        }
        if (result.ids !== null) {
          setSelectedMemberIds(result.ids);
        }
        // Only a successful (re-)read clears the failure flag (T7-10).
        setCouncilSelectionLoadFailed(false);
        setCouncilSelectionLoaded(true);
        // A clean (re-)read clears any stale failure notice; normalization
        // shows the (proposal-wording) notice instead.
        setCouncilNotice(
          result.outcome === 'normalized' ? COUNCIL_NORMALIZED_NOTICE : null,
        );
      } catch (error) {
        console.warn('Unable to load Council selection.', error);
        if (!isActive) {
          return;
        }
        setCouncilSelectionLoadFailed(true);
        setCouncilSelectionLoaded(true);
        setCouncilNotice(COUNCIL_READ_FAILED_NOTICE);
      }
    };

    void loadCouncilSelection();

    return () => {
      isActive = false;
    };
  }, [councilReloadNonce]);

  useEffect(() => {
    if (!councilSelectionLoaded || councilSelectionLoadFailed) {
      return;
    }

    const saveCouncilSelection = async () => {
      try {
        await AsyncStorage.setItem(
          COUNCIL_SELECTION_STORAGE_KEY,
          JSON.stringify(selectedMemberIds),
        );
      } catch (error) {
        console.warn('Unable to save Council selection.', error);
      }
    };

    void saveCouncilSelection();
  }, [selectedMemberIds, councilSelectionLoaded, councilSelectionLoadFailed]);

  // T7-10: tapping a member must NOT clear the load-failure flag. The flag is
  // cleared only by a successful (re-)read in the load effect, so a failed
  // read can never be overwritten by the first tap.
  const toggleCouncilMember = (memberId: string) => {
    setSelectedMemberIds((current) =>
      current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId],
    );
  };

  const selectAllCouncilMembers = () => {
    setSelectedMemberIds(FOUNDING_MEMBERS.map((member) => member.id));
  };

  const clearAllCouncilMembers = () => {
    setSelectedMemberIds([]);
  };

  const activeCouncilMembers = selectedMemberIds
    .map((id) => councilMemberById(id))
    .filter(
      (member): member is FoundingMember =>
        member !== undefined && !dismissedMembers.includes(member.name),
    );

  const beginQueenAction = () => {
    if (actionBusy) {
      return false;
    }
    setActionBusy(true);
    setTimeout(() => setActionBusy(false), 300);
    return true;
  };

  const interruptCouncil = () => {
    if (actionBusy || meetingPaused || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setInterruptedSpeaker(activeCouncilMembers[0]?.name ?? null);
    setQueenMessage('Speaking turn interrupted.');
  };

  const toggleMemberMute = (memberName: string) => {
    if (actionBusy || meetingPaused || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    const isMuted = mutedMembers.includes(memberName);
    setMutedMembers((current) =>
      isMuted
        ? current.filter((name) => name !== memberName)
        : [...current, memberName],
    );
    setQueenMessage(`${memberName} ${isMuted ? 'unmuted' : 'muted'}.`);
  };

  const pauseCouncil = () => {
    if (actionBusy || meetingPaused || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setMeetingPaused(true);
    setQueenMessage('Council paused.');
  };

  const resumeCouncil = () => {
    if (actionBusy || !meetingPaused || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setMeetingPaused(false);
    setQueenMessage('Council resumed.');
  };

  const setCouncilRedirect = () => {
    if (actionBusy || meetingPaused || meetingEnded || !redirectInput.trim()) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setRedirectInstruction(redirectInput.trim());
    setRedirectInput('');
    setQueenMessage('New instruction set.');
  };

  const requestMemberDismiss = (memberName: string) => {
    if (actionBusy || meetingPaused || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setConfirmingDismiss(memberName);
    setQueenMessage(`Confirm dismissing ${memberName}?`);
  };

  const confirmMemberDismiss = () => {
    if (actionBusy || meetingPaused || meetingEnded || !confirmingDismiss) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    const memberName = confirmingDismiss;
    setDismissedMembers((current) =>
      current.includes(memberName) ? current : [...current, memberName],
    );
    setConfirmingDismiss(null);
    setQueenMessage(`${memberName} dismissed from this meeting. Profile kept.`);
  };

  const cancelMemberDismiss = () => {
    if (!beginQueenAction()) {
      return;
    }
    setConfirmingDismiss(null);
    setQueenMessage('Dismissal cancelled.');
  };

  const requestEndMeeting = () => {
    if (actionBusy || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setConfirmingEnd(true);
    setQueenMessage('Confirm ending this meeting?');
  };

  const confirmEndMeeting = () => {
    if (actionBusy || meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setMeetingEnded(true);
    setMeetingPaused(false);
    setConfirmingEnd(false);
    setQueenMessage('Meeting ended. History and saved selections kept.');
  };

  const cancelEndMeeting = () => {
    if (!beginQueenAction()) {
      return;
    }
    setConfirmingEnd(false);
    setQueenMessage('Ending meeting cancelled.');
  };

  const startNewMeeting = () => {
    if (actionBusy || !meetingEnded) {
      return;
    }
    if (!beginQueenAction()) {
      return;
    }
    setMeetingEnded(false);
    setDismissedMembers([]);
    setMutedMembers([]);
    setInterruptedSpeaker(null);
    setRedirectInstruction('');
    setConfirmingDismiss(null);
    setConfirmingEnd(false);
    setQueenMessage('New meeting started.');
  };

  const completed = useMemo(() => tasks.filter((task) => task.done).length, [tasks]);

  // Shared sort (My Day AND the Home card) — one ordering everywhere.
  const sortedTasks = useMemo(() => sortTasks(tasks, todayIso()), [tasks]);

  const taskCategories = useMemo(() => {
    const seen: string[] = [];
    tasks.forEach((task) => {
      if (!seen.includes(task.category)) {
        seen.push(task.category);
      }
    });
    return seen;
  }, [tasks]);

  const visibleTasks = useMemo(
    () =>
      filterTasks(
        sortedTasks,
        taskSearch,
        taskFilter,
        taskCategoryFilter,
        todayIso(),
      ),
    [sortedTasks, taskSearch, taskFilter, taskCategoryFilter],
  );

  // T7-10: toggling a task must NOT clear the load-failure flag. The flag is
  // cleared only by a successful (re-)read in the load effect, so a failed
  // read can never be overwritten by the first tap.
  const toggleTask = (id: string) => {
    setTasks((current) => {
      const target = current.find((task) => task.id === id);
      if (!target) {
        return current;
      }
      const nextDone = !target.done;
      const updated = current.map((task) =>
        task.id === id ? { ...task, done: nextDone } : task,
      );
      if (nextDone && (target.repeat === 'daily' || target.repeat === 'weekly')) {
        const nextDue =
          target.dueDate !== null
            ? addDaysIso(target.dueDate, target.repeat === 'daily' ? 1 : 7)
            : null;
        const nextTask: Task = {
          ...target,
          id: newTaskId(),
          done: false,
          dueDate: nextDue,
          subtasks: target.subtasks.map((subtask) => ({ ...subtask, done: false })),
          createdAt: new Date().toISOString(),
        };
        return [...updated, nextTask];
      }
      return updated;
    });
  };

  const addTask = (title: string) => {
    const trimmed = title.trim();
    if (trimmed === '') {
      setTaskMessage('Give it a name first — even a tiny one counts.');
      return;
    }
    if (isDuplicateTask(tasks, trimmed, null, 'General')) {
      setTaskMessage('That one is already on your list.');
      return;
    }
    const task: Task = {
      id: newTaskId(),
      title: trimmed,
      done: false,
      priority: 'medium',
      dueDate: null,
      category: 'General',
      notes: '',
      subtasks: [],
      repeat: 'none',
      createdAt: new Date().toISOString(),
    };
    setTasks((current) => [...current, task]);
    setNewTaskTitle('');
    setTaskMessage(null);
  };

  const editTask = (
    id: string,
    patch: Partial<Omit<Task, 'id' | 'createdAt'>>,
  ) => {
    if (patch.title !== undefined && patch.title.trim() === '') {
      setTaskMessage('A task needs a name — the old one is kept.');
      return;
    }
    setTasks((current) =>
      current.map((task) =>
        task.id === id
          ? {
              ...task,
              ...patch,
              title:
                patch.title !== undefined ? patch.title.trim() : task.title,
            }
          : task,
      ),
    );
  };

  const deleteTask = (id: string) => {
    setTasks((current) => current.filter((task) => task.id !== id));
    if (expandedTaskId === id) {
      setExpandedTaskId(null);
      setEditingDraft(null);
    }
    setConfirmingDeleteTask(null);
  };

  const toggleSubtask = (taskId: string, subtaskId: string) => {
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? {
              ...task,
              subtasks: task.subtasks.map((subtask) =>
                subtask.id === subtaskId
                  ? { ...subtask, done: !subtask.done }
                  : subtask,
              ),
            }
          : task,
      ),
    );
  };

  const addSubtask = (taskId: string, title: string) => {
    const trimmed = title.trim();
    if (trimmed === '') {
      setTaskMessage('Give the step a name first.');
      return;
    }
    const subtask: Subtask = {
      id: newTaskId(),
      title: trimmed,
      done: false,
    };
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? { ...task, subtasks: [...task.subtasks, subtask] }
          : task,
      ),
    );
    setNewSubtaskTitle('');
  };

  const deleteSubtask = (taskId: string, subtaskId: string) => {
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? {
              ...task,
              subtasks: task.subtasks.filter(
                (subtask) => subtask.id !== subtaskId,
              ),
            }
          : task,
      ),
    );
  };

  const expandTaskEditor = (task: Task) => {
    setExpandedTaskId(task.id);
    setEditingDraft({
      id: task.id,
      title: task.title,
      notes: task.notes,
      dueDate: task.dueDate ?? '',
      category: task.category,
      priority: task.priority,
      repeat: task.repeat,
    });
    setConfirmingDeleteTask(null);
    setTaskMessage(null);
  };

  const closeTaskEditor = () => {
    setExpandedTaskId(null);
    setEditingDraft(null);
    setConfirmingDeleteTask(null);
    setNewSubtaskTitle('');
    setTaskMessage(null);
  };

  const saveTaskEditor = () => {
    if (!editingDraft) {
      return;
    }
    const dueDate = editingDraft.dueDate.trim();
    if (dueDate !== '' && !isValidDueDate(dueDate)) {
      setTaskMessage('That date does not look right — use YYYY-MM-DD, like 2026-12-01.');
      return;
    }
    const category =
      editingDraft.category.trim() === '' ? 'General' : editingDraft.category.trim();
    editTask(editingDraft.id, {
      title: editingDraft.title,
      notes: editingDraft.notes,
      dueDate: dueDate === '' ? null : dueDate,
      category,
      priority: editingDraft.priority,
      repeat: editingDraft.repeat,
    });
    // editTask refuses an empty title and leaves the editor open with the message.
    if (editingDraft.title.trim() !== '') {
      closeTaskEditor();
    }
  };

  const retryTasksLoad = () => {
    setTasksReloadNonce((current) => current + 1);
  };

  const retryCouncilLoad = () => {
    setCouncilReloadNonce((current) => current + 1);
  };

  const dismissNotices = () => {
    setTasksNotice(null);
    setCouncilNotice(null);
  };

  const renderHome = () => (
    <>
      <View style={styles.hero}>
        <View style={styles.mascotPlaceholder}>
          <Text style={styles.mascotPlaceholderText}>MASCOT{'\n'}PLACEHOLDER</Text>
        </View>
        <View style={styles.heroCopy}>
          <Text style={styles.eyebrow}>YOUR PERSONAL AI COMPANION</Text>
          <Text style={styles.heroTitle}>You’re ready.{ '\n' }Let’s make today count.</Text>
          <Text style={styles.heroSub}>One place for your plans, ideas and next steps.</Text>
        </View>
        <Text style={styles.mascotNote}>Mascot placeholder — the exact winged-unicorn Muse artwork goes here. No substitute image is used.</Text>
      </View>

      <TouchableOpacity style={styles.findButton} onPress={() => setOpportunitiesOpen(true)} activeOpacity={0.85}>
        <Text style={styles.findButtonText}>FIND ME OPPORTUNITIES</Text>
      </TouchableOpacity>
      <Text style={styles.explainer}>I’m Ready helps you find work and income opportunities that fit you, and keeps your plans, tasks and goals in one place.</Text>

      <TouchableOpacity style={styles.aiCard} onPress={() => setScreen('council')} activeOpacity={0.85}>
        <View style={styles.aiIcon}><Text style={styles.aiIconText}>✦</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>Talk to your AI team</Text>
          <Text style={styles.cardSub}>Ask a question, plan something or get help.</Text>
        </View>
        <Text style={styles.arrow}>›</Text>
      </TouchableOpacity>

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Your day</Text>
        <TouchableOpacity onPress={() => setTab('My Day')}><Text style={styles.seeAll}>See all</Text></TouchableOpacity>
      </View>
      <View style={styles.card}>
        <View style={styles.progressRow}>
          <Text style={styles.cardTitle}>A few small steps</Text>
          <Text style={styles.progressText}>{completed}/{tasks.length} done</Text>
        </View>
        <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${tasks.length === 0 ? 0 : (completed / tasks.length) * 100}%` }]} /></View>
        {sortedTasks.slice(0, 2).map((task) => (
          <TouchableOpacity key={task.id} style={styles.taskRow} onPress={() => toggleTask(task.id)} activeOpacity={0.7} accessibilityRole="checkbox" accessibilityLabel={`Mark ${task.title} as ${task.done ? 'not done' : 'done'}`} testID={`toggleTask-${task.id}`}>
            <View style={[styles.check, task.done && styles.checkDone]}>{task.done ? <Text style={styles.checkMark}>✓</Text> : null}</View>
            <Text style={[styles.taskText, task.done && styles.taskDone]}>{task.title}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Your spaces</Text></View>
      <View style={styles.grid}>
        <QuickCard icon="☀️" title="My Day" subtitle="Tasks & routines" onPress={() => setTab('My Day')} />
        <QuickCard icon="🎯" title="Goals" subtitle="Make progress" onPress={() => setTab('Goals')} />
        <QuickCard icon="✨" title="AI Council" subtitle="Work together" onPress={() => setScreen('council')} />
        <QuickCard icon="💼" title="Income Finder" subtitle="Explore work" onPress={() => setTab('Goals')} />
      </View>
    </>
  );

  const renderOpportunities = () => (
    <View style={styles.emptyPanel}>
      <View style={styles.largeIcon}><Text style={{ fontSize: 34 }}>💼</Text></View>
      <Text style={styles.emptyTitle}>Opportunities for you</Text>
      <Text style={styles.emptySub}>Matched work and income opportunities will appear here. For now, this is a preview of the flow — connecting to real opportunities comes next.</Text>
      <TouchableOpacity style={styles.backButton} onPress={() => setOpportunitiesOpen(false)} activeOpacity={0.8}>
        <Text style={styles.backButtonText}>← Back to Home</Text>
      </TouchableOpacity>
    </View>
  );

  const renderMyDay = () => {
    const today = todayIso();
    const filterChips: { key: TaskFilter; label: string }[] = [
      { key: 'all', label: 'All' },
      { key: 'today', label: 'Today' },
      { key: 'upcoming', label: 'Upcoming' },
      { key: 'overdue', label: 'Overdue' },
      { key: 'completed', label: 'Completed' },
    ];
    return (
      <View style={styles.todoPanel}>
        <View style={styles.largeIcon}><Text style={{ fontSize: 34 }}>☀️</Text></View>
        <Text style={styles.emptyTitle}>Your day, your pace.</Text>
        <Text style={styles.emptySub}>A flexible place for tasks and routines. You can change or reschedule anything.</Text>

        <View style={styles.addRow}>
          <TextInput
            style={styles.addInput}
            value={newTaskTitle}
            onChangeText={setNewTaskTitle}
            onSubmitEditing={() => addTask(newTaskTitle)}
            placeholder="Add something to do…"
            placeholderTextColor={C.muted}
            accessibilityRole="text"
            accessibilityLabel="Add a task"
            testID="addTaskInput"
            returnKeyType="done"
          />
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => addTask(newTaskTitle)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Add task"
            testID="addTaskButton"
          >
            <Text style={styles.addButtonText}>Add</Text>
          </TouchableOpacity>
        </View>
        {taskMessage ? (
          <Text style={styles.taskMessage} accessibilityLiveRegion="polite">{taskMessage}</Text>
        ) : null}

        <TextInput
          style={styles.searchInput}
          value={taskSearch}
          onChangeText={setTaskSearch}
          placeholder="Search tasks and notes…"
          placeholderTextColor={C.muted}
          accessibilityRole="search"
          accessibilityLabel="Search tasks"
          testID="taskSearchInput"
          returnKeyType="search"
        />

        <View style={styles.chipRow}>
          {filterChips.map((chip) => (
            <TouchableOpacity
              key={chip.key}
              style={[styles.chip, taskFilter === chip.key && styles.chipSelected]}
              onPress={() => setTaskFilter(chip.key)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Filter tasks: ${chip.label}`}
              testID={`filterChip-${chip.key}`}
            >
              <Text style={[styles.chipText, taskFilter === chip.key && styles.chipTextSelected]}>{chip.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.chipRow}>
          <TouchableOpacity
            style={[styles.chip, taskCategoryFilter === 'All categories' && styles.chipSelected]}
            onPress={() => setTaskCategoryFilter('All categories')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Show all categories"
            testID="filterChip-category-all"
          >
            <Text style={[styles.chipText, taskCategoryFilter === 'All categories' && styles.chipTextSelected]}>All categories</Text>
          </TouchableOpacity>
          {taskCategories.map((category) => (
            <TouchableOpacity
              key={category}
              style={[styles.chip, taskCategoryFilter === category && styles.chipSelected]}
              onPress={() => setTaskCategoryFilter(category)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Filter by category ${category}`}
              testID={`filterChip-category-${category}`}
            >
              <Text style={[styles.chipText, taskCategoryFilter === category && styles.chipTextSelected]}>{category}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tasks.length === 0 ? (
          <Text style={styles.emptySub}>Nothing here yet — add your first small step when you’re ready.</Text>
        ) : visibleTasks.length === 0 ? (
          <Text style={styles.emptySub}>Nothing matches that filter.</Text>
        ) : (
          visibleTasks.map((task) => {
            const isExpanded = expandedTaskId === task.id;
            const doneSubtasks = task.subtasks.filter((subtask) => subtask.done).length;
            const label = dueDateLabel(task.dueDate, today);
            const isOverdue =
              task.dueDate !== null && task.dueDate < today && !task.done;
            return (
              <View key={task.id} style={styles.todoItem}>
                <View style={styles.todoRow}>
                  <TouchableOpacity
                    onPress={() => toggleTask(task.id)}
                    activeOpacity={0.7}
                    accessibilityRole="checkbox"
                    accessibilityLabel={`Mark ${task.title} as ${task.done ? 'not done' : 'done'}`}
                    testID={`toggleTask-${task.id}`}
                    style={styles.todoCheckButton}
                  >
                    <View style={[styles.check, task.done && styles.checkDone]}>
                      {task.done ? <Text style={styles.checkMark}>✓</Text> : null}
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.todoTitleButton}
                    onPress={() => (isExpanded ? closeTaskEditor() : expandTaskEditor(task))}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`${isExpanded ? 'Close editor for' : 'Edit'} ${task.title}`}
                    testID={`editTask-${task.id}`}
                  >
                    <Text style={[styles.taskText, task.done && styles.taskDone]}>{task.title}</Text>
                    <View style={styles.todoMetaRow}>
                      <View
                        style={[
                          styles.priorityDot,
                          task.priority === 'high'
                            ? styles.priorityDotHigh
                            : task.priority === 'low'
                              ? styles.priorityDotLow
                              : styles.priorityDotMedium,
                        ]}
                      />
                      <Text style={styles.priorityText}>{task.priority}</Text>
                      {label ? (
                        <Text style={[styles.dueLabel, isOverdue && styles.dueLabelOverdue]}>{label}</Text>
                      ) : null}
                      <Text style={styles.categoryTag}>{task.category}</Text>
                      {task.subtasks.length > 0 ? (
                        <Text style={styles.subtaskProgress}>{doneSubtasks}/{task.subtasks.length}</Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                </View>
                {isExpanded && editingDraft ? (
                  <View style={styles.editorPanel}>
                    <Text style={styles.editorLabel}>Title</Text>
                    <TextInput
                      style={styles.editorInput}
                      value={editingDraft.title}
                      onChangeText={(value) => setEditingDraft({ ...editingDraft, title: value })}
                      accessibilityRole="text"
                      accessibilityLabel="Edit task title"
                      testID="editTaskTitle"
                    />
                    <Text style={styles.editorLabel}>Notes</Text>
                    <TextInput
                      style={[styles.editorInput, styles.editorNotes]}
                      value={editingDraft.notes}
                      onChangeText={(value) => setEditingDraft({ ...editingDraft, notes: value })}
                      multiline
                      placeholder="Anything that helps…"
                      placeholderTextColor={C.muted}
                      accessibilityRole="text"
                      accessibilityLabel="Edit task notes"
                      testID="editTaskNotes"
                    />
                    <Text style={styles.editorLabel}>Priority</Text>
                    <View style={styles.pickerRow}>
                      {TASK_PRIORITIES.map((priority) => (
                        <TouchableOpacity
                          key={priority}
                          style={[styles.chip, editingDraft.priority === priority && styles.chipSelected]}
                          onPress={() => setEditingDraft({ ...editingDraft, priority })}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Set priority ${priority}`}
                          testID={`priorityPicker-${priority}`}
                        >
                          <Text style={[styles.chipText, editingDraft.priority === priority && styles.chipTextSelected]}>
                            {priority === 'low' ? 'Low' : priority === 'medium' ? 'Medium' : 'High'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.editorLabel}>Due date</Text>
                    <View style={styles.addRow}>
                      <TextInput
                        style={styles.addInput}
                        value={editingDraft.dueDate}
                        onChangeText={(value) => setEditingDraft({ ...editingDraft, dueDate: value })}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor={C.muted}
                        accessibilityRole="text"
                        accessibilityLabel="Edit due date, format year month day"
                        testID="taskDueDateInput"
                      />
                      <TouchableOpacity
                        style={styles.chip}
                        onPress={() => setEditingDraft({ ...editingDraft, dueDate: todayIso() })}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Set due date to today"
                        testID="dueDateToday"
                      >
                        <Text style={styles.chipText}>Today</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.chip}
                        onPress={() => setEditingDraft({ ...editingDraft, dueDate: addDaysIso(todayIso(), 1) })}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Set due date to tomorrow"
                        testID="dueDateTomorrow"
                      >
                        <Text style={styles.chipText}>Tomorrow</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.chip}
                        onPress={() => setEditingDraft({ ...editingDraft, dueDate: '' })}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Clear due date"
                        testID="dueDateClear"
                      >
                        <Text style={styles.chipText}>Clear</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.editorLabel}>Category</Text>
                    <TextInput
                      style={styles.editorInput}
                      value={editingDraft.category}
                      onChangeText={(value) => setEditingDraft({ ...editingDraft, category: value })}
                      accessibilityRole="text"
                      accessibilityLabel="Edit category"
                      testID="editTaskCategory"
                    />
                    <View style={styles.chipRow}>
                      {taskCategories.map((category) => (
                        <TouchableOpacity
                          key={category}
                          style={[styles.chip, editingDraft.category === category && styles.chipSelected]}
                          onPress={() => setEditingDraft({ ...editingDraft, category })}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Set category ${category}`}
                          testID={`categoryPicker-${category}`}
                        >
                          <Text style={[styles.chipText, editingDraft.category === category && styles.chipTextSelected]}>{category}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.editorLabel}>Repeat</Text>
                    <View style={styles.pickerRow}>
                      {TASK_REPEATS.map((repeat) => (
                        <TouchableOpacity
                          key={repeat}
                          style={[styles.chip, editingDraft.repeat === repeat && styles.chipSelected]}
                          onPress={() => setEditingDraft({ ...editingDraft, repeat })}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Set repeat ${repeat}`}
                          testID={`repeatPicker-${repeat}`}
                        >
                          <Text style={[styles.chipText, editingDraft.repeat === repeat && styles.chipTextSelected]}>
                            {repeat === 'none' ? 'None' : repeat === 'daily' ? 'Daily' : 'Weekly'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.editorLabel}>Smaller steps</Text>
                    {task.subtasks.map((subtask) => (
                      <View key={subtask.id} style={styles.subtaskRow}>
                        <TouchableOpacity
                          onPress={() => toggleSubtask(task.id, subtask.id)}
                          activeOpacity={0.7}
                          accessibilityRole="checkbox"
                          accessibilityLabel={`Mark step ${subtask.title} as ${subtask.done ? 'not done' : 'done'}`}
                          testID={`toggleSubtask-${subtask.id}`}
                          style={styles.todoCheckButton}
                        >
                          <View style={[styles.check, subtask.done && styles.checkDone]}>
                            {subtask.done ? <Text style={styles.checkMark}>✓</Text> : null}
                          </View>
                        </TouchableOpacity>
                        <Text style={[styles.taskText, subtask.done && styles.taskDone]}>{subtask.title}</Text>
                        <TouchableOpacity
                          onPress={() => deleteSubtask(task.id, subtask.id)}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove step ${subtask.title}`}
                          testID={`deleteSubtask-${subtask.id}`}
                        >
                          <Text style={styles.removeText}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                    <View style={styles.addRow}>
                      <TextInput
                        style={styles.addInput}
                        value={newSubtaskTitle}
                        onChangeText={setNewSubtaskTitle}
                        onSubmitEditing={() => addSubtask(task.id, newSubtaskTitle)}
                        placeholder="Add a smaller step…"
                        placeholderTextColor={C.muted}
                        accessibilityRole="text"
                        accessibilityLabel="Add a smaller step"
                        testID="addSubtaskInput"
                        returnKeyType="done"
                      />
                      <TouchableOpacity
                        style={styles.addButton}
                        onPress={() => addSubtask(task.id, newSubtaskTitle)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Add smaller step"
                        testID="addSubtaskButton"
                      >
                        <Text style={styles.addButtonText}>Add</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.editorActions}>
                      <TouchableOpacity
                        style={[styles.queenButton, styles.editorSaveButton]}
                        onPress={saveTaskEditor}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Save task changes"
                        testID="saveTaskButton"
                      >
                        <Text style={styles.queenButtonText}>Save changes</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.queenButton, styles.queenButtonSecondary]}
                        onPress={closeTaskEditor}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Close task editor without saving"
                        testID="closeTaskEditorButton"
                      >
                        <Text style={styles.queenButtonSecondaryText}>Close</Text>
                      </TouchableOpacity>
                    </View>
                    {confirmingDeleteTask === task.id ? (
                      <View style={styles.deleteConfirmRow}>
                        <Text style={styles.deleteConfirmText}>Remove this task?</Text>
                        <TouchableOpacity
                          style={[styles.queenButton, styles.queenEndButton]}
                          onPress={() => deleteTask(task.id)}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel="Confirm removing this task"
                          testID="confirmDeleteTaskButton"
                        >
                          <Text style={styles.queenButtonText}>Remove</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.queenButton, styles.queenButtonSecondary]}
                          onPress={() => setConfirmingDeleteTask(null)}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel="Keep this task"
                          testID="cancelDeleteTaskButton"
                        >
                          <Text style={styles.queenButtonSecondaryText}>Keep it</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[styles.queenButton, styles.queenButtonSecondary, styles.deleteTaskButton]}
                        onPress={() => setConfirmingDeleteTask(task.id)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${task.title}`}
                        testID="deleteTaskButton"
                      >
                        <Text style={styles.queenButtonSecondaryText}>Remove task</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </View>
    );
  };

  const renderOther = () => {
    if (tab === 'My Day') {
      return renderMyDay();
    }
    const content: Record<Exclude<Tab, 'Home'>, { title: string; sub: string; icon: string }> = {
      'My Day': { title: 'Your day, your pace.', sub: 'A flexible place for tasks and routines. You can change or reschedule anything.', icon: '☀️' },
      Goals: { title: 'Small steps add up.', sub: 'Keep your personal goals and projects moving forward.', icon: '🎯' },
      Profile: { title: 'Your I’m Ready space.', sub: 'Manage your preferences, connected services and AI team when those features are added.', icon: '⚙️' },
    };
    const item = content[tab as Exclude<Tab, 'Home'>];
    return (
      <View style={styles.emptyPanel}>
        <View style={styles.largeIcon}><Text style={{ fontSize: 34 }}>{item.icon}</Text></View>
        <Text style={styles.emptyTitle}>{item.title}</Text>
        <Text style={styles.emptySub}>{item.sub}</Text>
        {tab === 'Profile' ? <Text style={styles.comingSoon}>AI connections and account settings will be added in later build steps.</Text> : null}
      </View>
    );
  };

  const renderCouncil = () => (
    <View>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Your AI team</Text>
        <TouchableOpacity onPress={() => setScreen('home')} activeOpacity={0.7}>
          <Text style={styles.seeAll}>Back</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Founding members</Text></View>
      <Text style={styles.explainer}>Planned provider association — assistant identities are planned to be associated with a provider; persona presets are character-inspired identities, not backed by a provider.</Text>
      <View style={styles.card}>
        {FOUNDING_MEMBERS.map((member) => (
          <View key={member.id} style={styles.taskRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{member.name}</Text>
              <Text style={styles.progressText}>
                {member.kind === 'planned-provider'
                  ? 'Planned provider association'
                  : 'Persona preset — character-inspired, not backed by a provider'}
              </Text>
              <Text style={styles.cardSub}>Role: {member.role}</Text>
              <Text style={styles.cardSub}>Personality: {member.personality}</Text>
              <Text style={styles.cardSub}>Department: {member.department}</Text>
            </View>
          </View>
        ))}
      </View>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Provider directory</Text></View>
      <View style={styles.card}>
        {PROVIDERS.map((provider) => (
          <View key={provider.name} style={[styles.taskRow, styles.progressRow]}>
            <Text style={styles.cardTitle}>{provider.name}</Text>
            <Text style={styles.progressText}>{provider.status}</Text>
          </View>
        ))}
      </View>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Meeting picker</Text></View>
      <View style={styles.progressRow}>
        <TouchableOpacity onPress={selectAllCouncilMembers} activeOpacity={0.7}>
          <Text style={styles.seeAll}>Select All</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={clearAllCouncilMembers} activeOpacity={0.7}>
          <Text style={styles.seeAll}>Clear All</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.card}>
        {FOUNDING_MEMBERS.map((member) => {
          const isSelected = selectedMemberIds.includes(member.id);
          return (
            <TouchableOpacity
              key={member.id}
              style={[styles.taskRow, styles.progressRow]}
              onPress={() => toggleCouncilMember(member.id)}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityLabel={`${isSelected ? 'Deselect' : 'Select'} ${member.name} for the Council meeting`}
              testID={`toggleCouncil-${member.id}`}
            >
              <View style={[styles.check, isSelected && styles.checkDone]}>
                {isSelected ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <Text style={styles.taskText}>{member.name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Queen's controls</Text></View>
      <View style={styles.queenPanel}>
        <Text style={styles.queenStatus}>
          Meeting: {meetingEnded ? 'Ended' : meetingPaused ? 'Paused' : 'Active'}
        </Text>
        <Text style={styles.queenStatus}>
          Current speaker: {meetingEnded ? 'None' : interruptedSpeaker ? 'Interrupted' : activeCouncilMembers[0]?.name ?? 'None'}
        </Text>
        <Text style={styles.queenNote}>
          Prototype controls — no live voice or AI connection yet. Providers are Planned. Mute, Interrupt and Redirect update this prototype only.
        </Text>
        <View style={styles.queenControlRow}>
          <TouchableOpacity
            style={[styles.queenButton, (activeCouncilMembers.length === 0 || meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
            onPress={interruptCouncil}
            disabled={activeCouncilMembers.length === 0 || meetingPaused || meetingEnded || actionBusy}
            accessibilityRole="button"
            accessibilityLabel="Interrupt selected speaker (prototype only)"
            testID="interruptCouncil"
          >
            <Text style={styles.queenButtonText}>Interrupt (prototype)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.queenButton, (meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
            onPress={pauseCouncil}
            disabled={meetingPaused || meetingEnded || actionBusy}
            accessibilityRole="button"
            accessibilityLabel="Pause Council meeting"
            testID="pauseCouncil"
          >
            <Text style={styles.queenButtonText}>Pause Council</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.queenButton, (!meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
            onPress={resumeCouncil}
            disabled={!meetingPaused || meetingEnded || actionBusy}
            accessibilityRole="button"
            accessibilityLabel="Resume Council meeting"
            testID="resumeCouncil"
          >
            <Text style={styles.queenButtonText}>Resume Council</Text>
          </TouchableOpacity>
        </View>
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={0}>
          <View style={styles.queenRedirectRow}>
            <TextInput
              style={styles.queenInput}
              value={redirectInput}
              onChangeText={setRedirectInput}
              onSubmitEditing={setCouncilRedirect}
              placeholder="New topic or instruction for the Council…"
              placeholderTextColor={C.muted}
              accessibilityRole="text"
              accessibilityLabel="Redirect instruction"
              testID="queenRedirectInput"
              returnKeyType="done"
            />
            <TouchableOpacity
              style={[styles.queenButton, styles.queenRedirectButton, (!redirectInput.trim() || meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
              onPress={setCouncilRedirect}
              disabled={!redirectInput.trim() || meetingPaused || meetingEnded || actionBusy}
              accessibilityRole="button"
              accessibilityLabel="Set Council instruction (prototype only)"
              testID="setCouncilInstruction"
            >
              <Text style={styles.queenButtonText}>Set instruction</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
        {redirectInstruction ? (
          <Text style={styles.queenInstruction}>
            Current instruction: {redirectInstruction}
          </Text>
        ) : null}
        <Text style={styles.queenSubheading}>Selected members</Text>
        {activeCouncilMembers.length === 0 ? (
          <Text style={styles.queenEmpty}>
            Select members in Meeting picker to show their controls here.
          </Text>
        ) : (
          activeCouncilMembers.map((member) => {
            const isMuted = mutedMembers.includes(member.name);
            return (
              <View key={member.name} style={styles.queenMemberRow}>
                <View style={styles.queenMemberInfo}>
                  <Text style={styles.queenMemberName}>{member.name}</Text>
                  <Text style={styles.queenMemberState}>
                    {isMuted ? 'Muted in this prototype' : 'Unmuted'}
                  </Text>
                </View>
                <View style={styles.queenMemberActions}>
                  <TouchableOpacity
                    style={[styles.queenButton, (meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
                    onPress={() => toggleMemberMute(member.name)}
                    disabled={meetingPaused || meetingEnded || actionBusy}
                    accessibilityRole="button"
                    accessibilityLabel={`${isMuted ? 'Unmute' : 'Mute'} ${member.name} (prototype only)`}
                    testID={`toggleMute-${member.name}`}
                  >
                    <Text style={styles.queenButtonText}>{isMuted ? 'Unmute' : 'Mute'}</Text>
                  </TouchableOpacity>
                  {confirmingDismiss === member.name ? (
                    <>
                      <TouchableOpacity
                        style={[styles.queenButton, (meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
                        onPress={confirmMemberDismiss}
                        disabled={meetingPaused || meetingEnded || actionBusy}
                        accessibilityRole="button"
                        accessibilityLabel={`Confirm dismissing ${member.name} from this meeting`}
                        testID={`confirmDismiss-${member.name}`}
                      >
                        <Text style={styles.queenButtonText}>Confirm</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.queenButton, actionBusy && styles.queenButtonDisabled]}
                        onPress={cancelMemberDismiss}
                        disabled={actionBusy}
                        accessibilityRole="button"
                        accessibilityLabel={`Cancel dismissing ${member.name}`}
                        testID={`cancelDismiss-${member.name}`}
                      >
                        <Text style={styles.queenButtonSecondaryText}>Cancel</Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <TouchableOpacity
                      style={[styles.queenButton, styles.queenButtonSecondary, (meetingPaused || meetingEnded || actionBusy) && styles.queenButtonDisabled]}
                      onPress={() => requestMemberDismiss(member.name)}
                      disabled={meetingPaused || meetingEnded || actionBusy}
                      accessibilityRole="button"
                      accessibilityLabel={`Dismiss ${member.name} from this meeting`}
                      testID={`dismissMember-${member.name}`}
                    >
                      <Text style={styles.queenButtonSecondaryText}>Dismiss</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        )}
        <View style={styles.queenControlRow}>
          <TouchableOpacity
            style={[styles.queenButton, styles.queenEndButton, (meetingEnded || actionBusy) && styles.queenButtonDisabled]}
            onPress={requestEndMeeting}
            disabled={meetingEnded || actionBusy}
            accessibilityRole="button"
            accessibilityLabel="End Council meeting"
            testID="endCouncilMeeting"
          >
            <Text style={styles.queenButtonText}>End Meeting</Text>
          </TouchableOpacity>
          {confirmingEnd ? (
            <>
              <TouchableOpacity
                style={[styles.queenButton, styles.queenEndButton, actionBusy && styles.queenButtonDisabled]}
                onPress={confirmEndMeeting}
                disabled={actionBusy}
                accessibilityRole="button"
                accessibilityLabel="Confirm ending Council meeting"
                testID="confirmEndCouncilMeeting"
              >
                <Text style={styles.queenButtonText}>Confirm End Meeting</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.queenButton, styles.queenButtonSecondary, actionBusy && styles.queenButtonDisabled]}
                onPress={cancelEndMeeting}
                disabled={actionBusy}
                accessibilityRole="button"
                accessibilityLabel="Cancel ending Council meeting"
                testID="cancelEndCouncilMeeting"
              >
                <Text style={styles.queenButtonSecondaryText}>Cancel</Text>
              </TouchableOpacity>
            </>
          ) : null}
          {meetingEnded ? (
            <TouchableOpacity
              style={[styles.queenButton, actionBusy && styles.queenButtonDisabled]}
              onPress={startNewMeeting}
              disabled={actionBusy}
              accessibilityRole="button"
              accessibilityLabel="Start a new Council meeting"
              testID="startNewCouncilMeeting"
            >
              <Text style={styles.queenButtonText}>Start a new meeting</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {queenMessage ? (
          <Text style={styles.queenMessage} accessibilityLiveRegion="polite">
            {queenMessage}
          </Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topBar}>
        <View style={styles.brandMark}><Text style={styles.brandMarkText}>IR</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandName}>I’m Ready</Text>
          <Text style={styles.brandTag}>YOUR LIFE, IN ONE PLACE</Text>
        </View>
        <View style={styles.statusDot} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {tasksNotice ? (
          <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
            <Text style={styles.noticeText}>{tasksNotice}</Text>
            <View style={styles.noticeActions}>
              {tasksLoadFailed ? (
                <TouchableOpacity
                  style={styles.noticeButton}
                  onPress={retryTasksLoad}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Try loading saved tasks again"
                  testID="retryTasksLoad"
                >
                  <Text style={styles.noticeButtonText}>Try again</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.noticeButton}
                onPress={dismissNotices}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss this notice"
                testID="dismissTasksNotice"
              >
                <Text style={styles.noticeButtonText}>Dismiss</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {councilNotice ? (
          <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
            <Text style={styles.noticeText}>{councilNotice}</Text>
            <View style={styles.noticeActions}>
              {councilSelectionLoadFailed ? (
                <TouchableOpacity
                  style={styles.noticeButton}
                  onPress={retryCouncilLoad}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Try loading saved Council picks again"
                  testID="retryCouncilLoad"
                >
                  <Text style={styles.noticeButtonText}>Try again</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.noticeButton}
                onPress={dismissNotices}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss this notice"
                testID="dismissCouncilNotice"
              >
                <Text style={styles.noticeButtonText}>Dismiss</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {screen === 'council' ? renderCouncil() : tab === 'Home' ? (opportunitiesOpen ? renderOpportunities() : renderHome()) : renderOther()}
        <Text style={styles.footer}>A little more organized. A little more you.</Text>
      </ScrollView>
      <View style={styles.tabBar}>
        {(['Home', 'My Day', 'Goals', 'Profile'] as Tab[]).map((name) => (
          <TouchableOpacity key={name} style={styles.tabButton} onPress={() => { setOpportunitiesOpen(false); setScreen('home'); setTab(name); }} activeOpacity={0.7} accessibilityRole="tab" accessibilityLabel={`${name} tab`} testID={`tab-${name}`}>
            <Text style={[styles.tabIcon, tab === name && styles.tabActive]}>{({ Home: '⌂', 'My Day': '☑', Goals: '◎', Profile: '○' } as Record<Tab, string>)[name]}</Text>
            <Text style={[styles.tabLabel, tab === name && styles.tabLabelActive]}>{name}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

function QuickCard({ icon, title, subtitle, onPress }: { icon: string; title: string; subtitle: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.quickCard} onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={title} testID={`quickCard-${title}`}>
      <Text style={styles.quickIcon}>{icon}</Text>
      <Text style={styles.quickTitle}>{title}</Text>
      <Text style={styles.quickSub}>{subtitle}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.background },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  brandMarkText: { color: C.white, fontWeight: '900', fontSize: 15 },
  brandName: { color: C.navy, fontWeight: '800', fontSize: 18, letterSpacing: -0.3 },
  brandTag: { color: C.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.2, marginTop: 2 },
  statusDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.teal },
  content: { paddingHorizontal: 18, paddingBottom: 22 },
  hero: { backgroundColor: C.navy, borderRadius: 25, padding: 20, minHeight: 210, overflow: 'hidden' },
  mascotPlaceholder: { position: 'absolute', right: 16, top: 16, width: 78, height: 78, borderRadius: 12, backgroundColor: 'rgba(10,186,181,0.16)', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.55)' },
  mascotPlaceholderText: { color: C.white, fontSize: 8, fontWeight: '900', textAlign: 'center', letterSpacing: 0.5, lineHeight: 11 },
  heroCopy: { paddingTop: 10, paddingRight: 78 },
  eyebrow: { color: C.teal, fontWeight: '800', fontSize: 9, letterSpacing: 1.4, marginBottom: 12 },
  heroTitle: { color: C.white, fontWeight: '900', fontSize: 27, lineHeight: 32, letterSpacing: -0.7 },
  heroSub: { color: '#D4DFE9', fontSize: 12, lineHeight: 18, marginTop: 10 },
  mascotNote: { color: '#AEBCCB', fontSize: 9, marginTop: 18 },
  findButton: { backgroundColor: C.teal, borderRadius: 18, paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  findButtonText: { color: C.white, fontWeight: '900', fontSize: 18, letterSpacing: 1 },
  explainer: { color: C.navy, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 12, paddingHorizontal: 10 },
  backButton: { backgroundColor: C.teal, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  backButtonText: { color: C.white, fontWeight: '900', fontSize: 14 },
  aiCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.white, borderRadius: 19, padding: 15, marginTop: 14, borderWidth: 1, borderColor: C.line },
  aiIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  aiIconText: { color: C.teal, fontSize: 24, fontWeight: '800' },
  cardTitle: { color: C.navy, fontSize: 14, fontWeight: '800' },
  cardSub: { color: C.muted, fontSize: 11, marginTop: 4, lineHeight: 16 },
  arrow: { color: C.teal, fontSize: 28, marginLeft: 8 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 23, marginBottom: 10 },
  sectionTitle: { color: C.navy, fontWeight: '900', fontSize: 17, letterSpacing: -0.3 },
  seeAll: { color: C.teal, fontSize: 12, fontWeight: '800' },
  card: { backgroundColor: C.white, borderRadius: 19, padding: 15, borderWidth: 1, borderColor: C.line },
  progressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressText: { color: C.teal, fontWeight: '800', fontSize: 11 },
  progressTrack: { height: 6, borderRadius: 4, backgroundColor: C.silver, marginTop: 12, marginBottom: 8, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: C.teal, borderRadius: 4 },
  taskRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 12 },
  taskRowFull: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line, width: '100%' },
  check: { width: 21, height: 21, borderRadius: 7, borderWidth: 1.5, borderColor: '#B8C5D0', marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  checkDone: { backgroundColor: C.teal, borderColor: C.teal },
  checkMark: { color: C.white, fontSize: 13, fontWeight: '900' },
  taskText: { color: C.navy, fontSize: 12, fontWeight: '600', flex: 1 },
  taskDone: { color: C.muted, textDecorationLine: 'line-through' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  quickCard: { width: '48.2%', backgroundColor: C.white, borderRadius: 18, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.line, minHeight: 112 },
  quickIcon: { fontSize: 22, marginBottom: 10 },
  quickTitle: { color: C.navy, fontSize: 13, fontWeight: '800' },
  quickSub: { color: C.muted, fontSize: 10, marginTop: 4 },
  emptyPanel: { backgroundColor: C.white, borderRadius: 24, minHeight: 350, alignItems: 'center', padding: 24, borderWidth: 1, borderColor: C.line },
  largeIcon: { width: 72, height: 72, borderRadius: 24, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center', marginTop: 10, marginBottom: 18 },
  emptyTitle: { color: C.navy, fontWeight: '900', fontSize: 23, textAlign: 'center' },
  emptySub: { color: C.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 9, marginBottom: 20 },
  comingSoon: { color: C.muted, fontSize: 11, textAlign: 'center', lineHeight: 17, marginTop: 20 },
  footer: { color: C.muted, textAlign: 'center', fontSize: 10, paddingVertical: 18 },
  tabBar: { flexDirection: 'row', backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, paddingBottom: 8 },
  tabButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  tabIcon: { color: '#9AA7B4', fontSize: 21, fontWeight: '700' },
  tabActive: { color: C.teal },
  tabLabel: { color: C.muted, fontSize: 9, marginTop: 3, fontWeight: '600' },
  tabLabelActive: { color: C.teal, fontWeight: '900' },
  queenPanel: { backgroundColor: C.white, borderRadius: 19, padding: 15, borderWidth: 1, borderColor: C.line, marginBottom: 12 },
  queenNote: { color: C.navy, backgroundColor: C.pale, borderRadius: 12, padding: 12, fontSize: 12, lineHeight: 18, marginTop: 10 },
  queenStatus: { color: C.navy, fontSize: 14, fontWeight: '800', marginTop: 5 },
  queenControlRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 8 },
  queenButton: { minHeight: 48, backgroundColor: C.teal, borderRadius: 12, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginTop: 8 },
  queenButtonDisabled: { opacity: 0.45 },
  queenButtonText: { color: C.white, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  queenButtonSecondary: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line },
  queenButtonSecondaryText: { color: C.navy, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  queenEndButton: { backgroundColor: C.navy },
  queenRedirectRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 8 },
  queenRedirectButton: { flexGrow: 1 },
  queenInput: { minHeight: 48, flexGrow: 1, flexBasis: 180, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.navy, backgroundColor: C.white, marginTop: 8 },
  queenInstruction: { color: C.navy, backgroundColor: C.pale, borderRadius: 12, padding: 12, fontSize: 13, lineHeight: 19, marginTop: 10 },
  queenSubheading: { color: C.navy, fontSize: 13, fontWeight: '800', marginTop: 18, marginBottom: 4 },
  queenEmpty: { color: C.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
  queenMemberRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 8 },
  queenMemberInfo: { flexGrow: 1, flexBasis: 90, paddingVertical: 4 },
  queenMemberName: { color: C.navy, fontSize: 13, fontWeight: '800' },
  queenMemberState: { color: C.muted, fontSize: 11, marginTop: 3 },
  queenMemberActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  queenMessage: { color: C.navy, backgroundColor: C.pale, borderRadius: 12, padding: 12, fontSize: 13, lineHeight: 18, marginTop: 14 },
  noticeBanner: { backgroundColor: C.pale, borderRadius: 14, borderWidth: 1, borderColor: C.teal, padding: 12, marginTop: 12 },
  noticeText: { color: C.navy, fontSize: 13, lineHeight: 19 },
  noticeActions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  noticeButton: { minHeight: 48, backgroundColor: C.teal, borderRadius: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginTop: 4 },
  noticeButtonText: { color: C.white, fontSize: 12, fontWeight: '800' },
  todoPanel: { backgroundColor: C.white, borderRadius: 24, minHeight: 350, alignItems: 'center', padding: 24, borderWidth: 1, borderColor: C.line },
  addRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', width: '100%', marginTop: 12 },
  addInput: { minHeight: 48, flexGrow: 1, flexBasis: 180, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.navy, backgroundColor: C.white, marginTop: 8 },
  addButton: { minHeight: 48, backgroundColor: C.teal, borderRadius: 12, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', marginLeft: 8, marginTop: 8 },
  addButtonText: { color: C.white, fontSize: 13, fontWeight: '800' },
  taskMessage: { color: C.navy, backgroundColor: C.pale, borderRadius: 12, padding: 10, fontSize: 12, lineHeight: 17, marginTop: 10, width: '100%' },
  searchInput: { minHeight: 48, width: '100%', borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.navy, backgroundColor: C.white, marginTop: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', marginTop: 8 },
  chip: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 24, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginTop: 8, backgroundColor: C.white },
  chipSelected: { backgroundColor: C.teal, borderColor: C.teal },
  chipText: { color: C.navy, fontSize: 12, fontWeight: '700' },
  chipTextSelected: { color: C.white, fontWeight: '800' },
  todoItem: { width: '100%', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6, marginTop: 6 },
  todoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  todoCheckButton: { minHeight: 48, justifyContent: 'center' },
  todoTitleButton: { flex: 1, alignItems: 'flex-start', justifyContent: 'center', minHeight: 48 },
  todoMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 4 },
  priorityDot: { width: 10, height: 10, borderRadius: 5, marginRight: 6 },
  priorityDotHigh: { backgroundColor: '#C0392B' },
  priorityDotMedium: { backgroundColor: '#D4A017' },
  priorityDotLow: { backgroundColor: C.teal },
  priorityText: { color: C.muted, fontSize: 11, fontWeight: '700', marginRight: 8, textTransform: 'capitalize' },
  dueLabel: { color: C.muted, fontSize: 11, fontWeight: '700', marginRight: 8 },
  dueLabelOverdue: { color: '#C0392B' },
  categoryTag: { color: C.navy, backgroundColor: C.pale, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, fontWeight: '700', marginRight: 8, overflow: 'hidden' },
  subtaskProgress: { color: C.teal, fontSize: 11, fontWeight: '800' },
  editorPanel: { backgroundColor: C.background, borderRadius: 14, padding: 12, marginTop: 6, marginBottom: 8, width: '100%' },
  editorLabel: { color: C.navy, fontSize: 12, fontWeight: '800', marginTop: 10 },
  editorInput: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, color: C.navy, backgroundColor: C.white, marginTop: 6 },
  editorNotes: { minHeight: 72, paddingTop: 12, textAlignVertical: 'top' },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  subtaskRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  removeText: { color: C.muted, fontSize: 16, fontWeight: '800', paddingHorizontal: 8 },
  editorActions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 },
  editorSaveButton: { flexGrow: 1 },
  deleteConfirmRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 12 },
  deleteConfirmText: { color: C.navy, fontSize: 13, fontWeight: '800', marginRight: 8 },
  deleteTaskButton: { marginTop: 12, alignSelf: 'flex-start' },
});