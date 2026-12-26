export type MemberStatus = 'free' | 'busy' | 'offline';
export type NavTab = 'board' | 'votes' | 'team' | 'chat' | 'tasks' | 'profile' | 'admin';

export interface Member {
  id: number;
  displayName: string;
  role: string;
  skills: string[];
  availability: string;
  status: MemberStatus;
  isAdmin: boolean;
  isStuck: boolean;
  stuckTaskTitle: string;
  lastSeenAt: string;
  isOnline: boolean;
  createdAt: string;
}

export interface Voter {
  id: number;
  displayName: string;
  role: string;
}

export interface HackathonAiReview {
  verdict: 'strong' | 'balanced' | 'risky';
  summary: string;
  pros: string[];
  cons: string[];
  bestFit: string;
  generatedAt: string;
}

export interface Hackathon {
  id: number;
  officialUrl: string;
  name: string;
  organiser: string;
  startDate: string | null;
  submissionDeadline: string | null;
  format: 'online' | 'in-person';
  location: string;
  prizeText: string;
  prizeAmount: number | null;
  participantCount: number | null;
  categories: string[];
  summary: string;
  source: string;
  lastSeenAt: string;
  isClosed: boolean;
  closedAt: string | null;
  isSelected: boolean;
  manualSelected: boolean;
  selectedAt: string | null;
  isMajor: boolean;
  isUrgent: boolean;
  isDemo: boolean;
  voteCount: number;
  hasVoted: boolean;
  voters: Voter[];
  aiReview?: HackathonAiReview | null;
  jitsiRoom: string | null;
  jitsiStartedBy: string | null;
  jitsiStartedAt: string | null;
  createdAt: string;
}

export interface BoardMeta {
  demoMode: boolean;
  lastSyncAt: string;
  lastGoodSyncAt: string;
  nextSyncAt: string;
  lastSyncSources: string[];
  lastSyncStatus: 'idle' | 'ok' | 'partial' | 'failed';
  lastSyncSummary: string;
  prizeThreshold: number;
  voteThreshold: number;
  maxMembers: number;
}

export interface AuthStatus {
  memberCount: number;
  maxMembers: number;
  isFull: boolean;
  members: Array<{ id: number; displayName: string; role: string }>;
  user: Member | null;
  lastSyncAt?: string | null;
  nextSyncAt?: string | null;
}

export type ChatMode = 'general' | 'brainstorm' | 'stack' | 'mvp' | 'pitch' | 'code';
export type RoutingStrategy = 'failover' | 'primary' | 'secondary' | 'round_robin';

export interface DiscoveredModel {
  id: string;
  slotId: 'primary' | 'secondary';
  slotLabel: string;
}

export interface ChatThread {
  id: number;
  title: string;
  mode: ChatMode;
  hackathonId: number | null;
  hackathonName: string | null;
  preferredModel: string;
  pinned: number;
  messageCount: number;
  lastMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  threadId?: number;
  role: 'user' | 'assistant';
  content: string;
  modelUsed?: string;
  slotUsed?: string;
  latencyMs?: number | null;
  tokensUsed?: number | null;
  createdAt: string;
}

export interface TeamMessage {
  id: number;
  hackathonId: number | null;
  hackathonName: string | null;
  userId: number;
  authorName: string;
  authorRole: string;
  content: string;
  isStuck: boolean;
  stuckTaskTitle: string;
  reactions: Record<string, number[]>;
  createdAt: string;
}

export interface SharedNote {
  id: number;
  hackathonId: number | null;
  title: string;
  content: string;
  linkUrl: string;
  pinned: boolean;
  authorName: string;
  createdAt: string;
}

export interface Poll {
  id: number;
  hackathonId: number | null;
  question: string;
  optionA: string;
  optionB: string;
  votesA: number;
  votesB: number;
  totalVotes: number;
  myVote: 'a' | 'b' | null;
  endsAt: string | null;
  isClosed: boolean;
  authorName: string;
  createdAt: string;
}

export interface Shoutout {
  id: number;
  fromName: string;
  toName: string;
  message: string;
  createdAt: string;
}

export interface Idea {
  id: number;
  hackathonId: number | null;
  title: string;
  body: string;
  color: 'amber' | 'coral' | 'mint' | 'sky';
  authorName: string;
  voteCount: number;
  hasVoted: boolean;
  createdAt: string;
}

export interface ChecklistItem {
  id: number;
  hackathonId: number | null;
  label: string;
  category: string;
  checked: boolean;
  createdAt: string;
}

export interface TimerState {
  name: 'focus' | 'pitch';
  durationSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  endsAt: string | null;
  serverNow: string;
}

export interface ActivityEntry {
  id: number;
  actorName: string;
  message: string;
  createdAt: string;
}

export interface TaskComment {
  id: number;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface TaskItem {
  id: number;
  hackathonId: number | null;
  title: string;
  description: string;
  status: 'todo' | 'in_progress' | 'done';
  assigneeId: number | null;
  assigneeName: string | null;
  creatorName: string;
  dueDate: string | null;
  sortOrder: number;
  isOverdue: boolean;
  comments: TaskComment[];
  createdAt: string;
  updatedAt: string;
}

export interface SubmissionItem {
  hackathonId: number;
  name: string;
  organiser: string;
  submissionDeadline: string | null;
  isSelected: boolean;
  isClosed: boolean;
  repoUrl: string;
  demoUrl: string;
  deckUrl: string;
  notes: string;
  updatedAt: string | null;
}

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  linkTab: NavTab;
  isRead: boolean;
  createdAt: string;
}

export interface ModerationQueueItem {
  type: string;
  id: number;
  authorName: string;
  preview: string;
  status: 'flagged' | 'pending';
  reason: string;
  createdAt: string;
}

export interface SyncDiagnostic {
  source: string;
  url: string;
  status: 'ok' | 'skipped_robots' | 'skipped_optional' | 'empty' | 'error';
  count: number;
  message: string;
  checkedAt: string;
}

export interface FeedSourceInfo {
  name: string;
  required: boolean;
  envVar: string;
  defaultUrl: string;
  format: string;
  configuredOverride: boolean;
}

export interface SlotPublicConfig {
  id: 'primary' | 'secondary';
  label: string;
  enabled: boolean;
  baseUrl: string;
  urlSource: 'admin' | 'env' | 'none';
  keyConfigured: boolean;
  keySource: 'admin' | 'env' | 'none';
  keyHint: string;
  defaultModel: string;
  models: string[];
  modelsFetchedAt: string;
  modelsError: string;
  ready: boolean;
}

export interface AdminAiSettings {
  primary: SlotPublicConfig;
  secondary: SlotPublicConfig;
  routingStrategy: RoutingStrategy;
  defaultChatModel: string;
  moderationModel: string;
  moderationEnabled: boolean;
  allowUserModelSelect: boolean;
  autoFetchModels: boolean;
  temperature: number;
  maxTokens: number;
  timeoutSeconds: number;
  hourlyLimit: number;
  monthlyCap: number;
  systemPrompt: string;
  moderationGuidelines: string;
  availableModels: DiscoveredModel[];
}

export interface AiUsageStats {
  monthlyUsed: number;
  monthlyCap: number;
  chatCount: number;
  moderationCount: number;
  totalTokens: number;
  avgLatencyMs: number;
  bySlot: Array<{ slotId: string; count: number; tokens: number }>;
}

export interface AdminOverview {
  queue: ModerationQueueItem[];
  config: {
    aiConfigured: boolean;
    primaryConfigured: boolean;
    secondaryConfigured: boolean;
    activeSlots: number;
    aiModel: string;
    aiModelLabel: string;
    aiMonthlyCap: number;
    aiMonthlyUsed: number;
    majorOrganisers: string[];
    prizeThreshold: number;
    demoMode: boolean;
    lastSyncAt: string;
    lastGoodSyncAt: string;
    nextSyncAt: string;
    lastSyncStatus: string;
    lastSyncSummary: string;
    syncDiagnostics: SyncDiagnostic[];
    feedSources: FeedSourceInfo[];
  };
  aiSettings: AdminAiSettings;
  aiUsage: AiUsageStats;
  members: Member[];
  hackathons: Hackathon[];
}
