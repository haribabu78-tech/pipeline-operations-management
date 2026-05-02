import { apiRequest } from "./client";
import {
  addFirestoreTaskComment,
  createFirestoreTask,
  createFirestoreWorkspace,
  clearAllFirestoreTaskNotifications,
  deleteFirestoreTaskMessage,
  getFirestoreTaskById,
  getFirestoreWorkspaceById,
  isFirestoreTasksActive,
  listFirestoreTaskNotifications,
  listFirestoreTasks,
  listFirestoreWorkspaceTasks,
  listFirestoreWorkspaces,
  markAllFirestoreTaskNotificationsRead,
  markFirestoreTaskNotificationRead,
  sendFirestoreTaskMessage,
  setFirestoreTaskReadReceipt,
  setFirestoreTaskTyping,
  subscribeFirestoreTaskNotifications,
  subscribeFirestoreTaskConversation,
  subscribeFirestoreTaskReadReceipts,
  subscribeFirestoreTaskUnreadCount,
  subscribeFirestoreTaskTyping,
  removeFirestoreTask,
  removeFirestoreWorkspace,
  updateFirestoreWorkspace,
  updateFirestoreTask
} from "./tasks-firestore";
import {
  Role,
  TaskConversationSnapshot,
  TaskMessageRecord,
  TaskOutgoingMessagePayload,
  TaskPollOptionRecord,
  TaskPollRecord,
  TaskPollVoteRecord,
  TaskNotificationRecord,
  TaskReadReceiptRecord,
  TaskRecord,
  TaskTypingRecord,
  WorkspaceRecord
} from "./types";

export interface TaskQuery {
  workspaceId?: string;
  assignedTo?: string;
  status?: TaskRecord["status"];
  includeDeleted?: boolean;
  deletedOnly?: boolean;
}

export interface WorkspaceQuery {
  includeDeleted?: boolean;
  deletedOnly?: boolean;
}

const TASK_ACTIVITY_PREFIX = "[[activity]] ";
const TASK_MESSAGE_PREFIX = "[[message]] ";

const toActivityComment = (value: string): string => `${TASK_ACTIVITY_PREFIX}${value}`;
const isActivityComment = (value: string): boolean => String(value ?? "").startsWith(TASK_ACTIVITY_PREFIX);
const fromActivityComment = (value: string): string => String(value ?? "").slice(TASK_ACTIVITY_PREFIX.length).trim();
const toMessageComment = (payload: TaskOutgoingMessagePayload): string => `${TASK_MESSAGE_PREFIX}${JSON.stringify(payload)}`;
const fromMessageComment = (value: string): TaskOutgoingMessagePayload | null => {
  const text = String(value ?? "");
  if (!text.startsWith(TASK_MESSAGE_PREFIX)) {
    return null;
  }
  try {
    const parsed = JSON.parse(text.slice(TASK_MESSAGE_PREFIX.length)) as TaskOutgoingMessagePayload;
    return parsed;
  } catch {
    return null;
  }
};

const randomId = (prefix: string): string => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

const normalizePollOptions = (options: TaskPollOptionRecord[]): TaskPollOptionRecord[] => {
  const seen = new Set<string>();
  const rows: TaskPollOptionRecord[] = [];
  for (const option of options) {
    const id = String(option.id ?? "").trim() || randomId("poll-option");
    const label = String(option.label ?? "").trim();
    if (!label) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, label });
  }
  return rows;
};

const normalizeOutgoingMessagePayload = (payload: TaskOutgoingMessagePayload): TaskOutgoingMessagePayload => {
  if (payload.type === "text") {
    return { type: "text", text: String(payload.text ?? "").trim() };
  }
  if (payload.type === "image") {
    return {
      type: "image",
      imageUrl: String(payload.imageUrl ?? "").trim(),
      text: String(payload.text ?? "").trim(),
      fileName: payload.fileName ? String(payload.fileName).trim() : undefined
    };
  }
  if (payload.type === "file") {
    return {
      type: "file",
      fileUrl: String(payload.fileUrl ?? "").trim(),
      fileName: String(payload.fileName ?? "").trim(),
      text: String(payload.text ?? "").trim(),
      mimeType: payload.mimeType ? String(payload.mimeType).trim() : undefined,
      sizeBytes: typeof payload.sizeBytes === "number" && Number.isFinite(payload.sizeBytes) ? payload.sizeBytes : undefined
    };
  }
  if (payload.type === "poll") {
    return {
      type: "poll",
      question: String(payload.question ?? "").trim(),
      pollId: payload.pollId ? String(payload.pollId).trim() : undefined,
      options: normalizePollOptions(payload.options ?? [])
    };
  }
  return {
    type: "poll-vote",
    pollId: String(payload.pollId ?? "").trim(),
    optionId: String(payload.optionId ?? "").trim(),
    text: String(payload.text ?? "").trim()
  };
};

const toLegacyMessageRecord = (
  taskId: string,
  comment: { id: string; userId: string; comment: string; timestamp: string }
): TaskMessageRecord | null => {
  const timestamp = normalizeTimestamp(comment.timestamp);
  const payload = fromMessageComment(comment.comment);
  if (!payload) {
    return {
      id: comment.id,
      taskId,
      text: comment.comment,
      senderId: comment.userId,
      createdAt: timestamp,
      clientCreatedAt: timestamp,
      source: "legacy-comment",
      deliveryState: "sent",
      messageType: "text"
    };
  }

  const normalizedPayload = normalizeOutgoingMessagePayload(payload);
  if (normalizedPayload.type === "text") {
    if (!normalizedPayload.text) return null;
    return {
      id: comment.id,
      taskId,
      text: normalizedPayload.text,
      senderId: comment.userId,
      createdAt: timestamp,
      clientCreatedAt: timestamp,
      source: "legacy-comment",
      deliveryState: "sent",
      messageType: "text"
    };
  }

  if (normalizedPayload.type === "image") {
    if (!normalizedPayload.imageUrl) return null;
    return {
      id: comment.id,
      taskId,
      text: normalizedPayload.text || "Image",
      senderId: comment.userId,
      createdAt: timestamp,
      clientCreatedAt: timestamp,
      source: "legacy-comment",
      deliveryState: "sent",
      messageType: "image",
      imageUrl: normalizedPayload.imageUrl,
      fileName: normalizedPayload.fileName
    };
  }

  if (normalizedPayload.type === "file") {
    if (!normalizedPayload.fileUrl || !normalizedPayload.fileName) return null;
    return {
      id: comment.id,
      taskId,
      text: normalizedPayload.text || normalizedPayload.fileName,
      senderId: comment.userId,
      createdAt: timestamp,
      clientCreatedAt: timestamp,
      source: "legacy-comment",
      deliveryState: "sent",
      messageType: "file",
      fileUrl: normalizedPayload.fileUrl,
      fileName: normalizedPayload.fileName,
      fileMimeType: normalizedPayload.mimeType,
      fileSizeBytes: normalizedPayload.sizeBytes
    };
  }

  if (normalizedPayload.type === "poll") {
    if (!normalizedPayload.question || normalizedPayload.options.length < 2) return null;
    const poll: TaskPollRecord = {
      pollId: normalizedPayload.pollId || comment.id,
      question: normalizedPayload.question,
      options: normalizedPayload.options
    };
    return {
      id: comment.id,
      taskId,
      text: poll.question,
      senderId: comment.userId,
      createdAt: timestamp,
      clientCreatedAt: timestamp,
      source: "legacy-comment",
      deliveryState: "sent",
      messageType: "poll",
      poll
    };
  }

  if (!normalizedPayload.pollId || !normalizedPayload.optionId) return null;
  const pollVote: TaskPollVoteRecord = {
    pollId: normalizedPayload.pollId,
    optionId: normalizedPayload.optionId
  };
  return {
    id: comment.id,
    taskId,
    text: normalizedPayload.text || "Voted on poll",
    senderId: comment.userId,
    createdAt: timestamp,
    clientCreatedAt: timestamp,
    source: "legacy-comment",
    deliveryState: "sent",
    messageType: "poll-vote",
    pollVote
  };
};

const toMessageActivityText = (payload: TaskOutgoingMessagePayload): string => {
  if (payload.type === "text") return `Message sent: ${toMessagePreview(payload.text)}`;
  if (payload.type === "image") return "Image shared.";
  if (payload.type === "file") return `File shared: ${payload.fileName}`;
  if (payload.type === "poll") return `Poll created: ${payload.question}`;
  return "Poll vote submitted.";
};

const normalizeTimestamp = (value: string): string => {
  const parsed = new Date(String(value ?? ""));
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
};

const toMessagePreview = (value: string, max = 120): string => {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }
  if (normalized.length <= max) {
    return normalized;
  }
  return `${normalized.slice(0, max - 3)}...`;
};

const isDataUrl = (value: string): boolean => /^data:/i.test(String(value ?? "").trim());

const buildLegacyConversationSnapshot = (task: TaskRecord): TaskConversationSnapshot => {
  const messages: TaskMessageRecord[] = [];
  const activities: TaskConversationSnapshot["activities"] = [];

  for (const comment of task.comments ?? []) {
    if (isActivityComment(comment.comment)) {
      const timestamp = normalizeTimestamp(comment.timestamp);
      activities.push({
        id: comment.id,
        taskId: task.id,
        userId: comment.userId,
        message: fromActivityComment(comment.comment),
        createdAt: timestamp
      });
      continue;
    }

    const legacyMessage = toLegacyMessageRecord(task.id, comment);
    if (legacyMessage) {
      messages.push(legacyMessage);
    }
  }

  const sortedMessages = [...messages].sort((left, right) => {
    if (left.createdAt === right.createdAt) {
      return left.id.localeCompare(right.id);
    }
    return left.createdAt.localeCompare(right.createdAt);
  });
  const sortedActivities = [...activities].sort((left, right) => right.createdAt.localeCompare(left.createdAt));

  return {
    taskId: task.id,
    messages: sortedMessages,
    activities: sortedActivities,
    typing: [],
    readReceipts: []
  };
};

const buildTaskQuery = (query: TaskQuery): string => {
  const params = new URLSearchParams();
  if (query.workspaceId) params.set("workspaceId", query.workspaceId);
  if (query.assignedTo) params.set("assignedTo", query.assignedTo);
  if (query.status) params.set("status", query.status);
  if (query.includeDeleted) params.set("includeDeleted", "1");
  if (query.deletedOnly) params.set("deletedOnly", "1");
  const value = params.toString();
  return value ? `?${value}` : "";
};

const buildWorkspaceQuery = (query: WorkspaceQuery): string => {
  const params = new URLSearchParams();
  if (query.includeDeleted) params.set("includeDeleted", "1");
  if (query.deletedOnly) params.set("deletedOnly", "1");
  const value = params.toString();
  return value ? `?${value}` : "";
};

export const tasksApi = {
  listWorkspaces(token: string, query: WorkspaceQuery = {}): Promise<{ workspaces: WorkspaceRecord[] }> {
    if (isFirestoreTasksActive()) {
      return listFirestoreWorkspaces(token, query).then((workspaces) => ({ workspaces }));
    }

    return apiRequest<{ workspaces: WorkspaceRecord[] }>(`/workspaces${buildWorkspaceQuery(query)}`, { method: "GET" }, { token });
  },
  getWorkspace(token: string, workspaceId: string): Promise<{ workspace: WorkspaceRecord }> {
    if (isFirestoreTasksActive()) {
      return getFirestoreWorkspaceById(token, workspaceId).then((workspace) => ({ workspace }));
    }

    return apiRequest(`/workspaces/${workspaceId}`, { method: "GET" }, { token });
  },
  createWorkspace(
    token: string,
    payload: {
      workspaceName: string;
      memberIds?: string[];
      visibility?: "Private" | "Organization-wide";
      boardRole?: Role;
    }
  ): Promise<{ workspace: WorkspaceRecord }> {
    if (isFirestoreTasksActive()) {
      return createFirestoreWorkspace(token, payload).then((workspace) => ({ workspace }));
    }

    return apiRequest(
      "/workspaces",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  removeWorkspace(token: string, workspaceId: string): Promise<{ ok: true }> {
    if (isFirestoreTasksActive()) {
      return removeFirestoreWorkspace(token, workspaceId).then(() => ({ ok: true as const }));
    }

    return apiRequest(`/workspaces/${workspaceId}`, { method: "DELETE" }, { token });
  },
  updateWorkspace(
    token: string,
    workspaceId: string,
    payload: Partial<
      Pick<
        WorkspaceRecord,
        "workspaceName" | "memberIds" | "visibility" | "boardRole" | "excludedMemberIds" | "isDeleted" | "deletedAt" | "deletedBy"
      >
    >
  ): Promise<{ workspace: WorkspaceRecord }> {
    if (isFirestoreTasksActive()) {
      return updateFirestoreWorkspace(token, workspaceId, payload).then((workspace) => ({ workspace }));
    }

    return apiRequest(
      `/workspaces/${workspaceId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  listWorkspaceTasks(
    token: string,
    workspaceId: string,
    queryFilter: Pick<TaskQuery, "includeDeleted" | "deletedOnly"> = {}
  ): Promise<{ tasks: TaskRecord[] }> {
    if (isFirestoreTasksActive()) {
      return listFirestoreWorkspaceTasks(token, workspaceId, queryFilter).then((tasks) => ({ tasks }));
    }

    return apiRequest(`/workspaces/${workspaceId}/tasks${buildTaskQuery(queryFilter)}`, { method: "GET" }, { token });
  },
  listTasks(token: string, query: TaskQuery = {}): Promise<{ tasks: TaskRecord[] }> {
    if (isFirestoreTasksActive()) {
      return listFirestoreTasks(token, query).then((tasks) => ({ tasks }));
    }

    return apiRequest<{ tasks: TaskRecord[] }>(`/tasks${buildTaskQuery(query)}`, { method: "GET" }, { token });
  },
  getTask(token: string, taskId: string): Promise<{ task: TaskRecord }> {
    if (isFirestoreTasksActive()) {
      return getFirestoreTaskById(token, taskId).then((task) => ({ task }));
    }

    return apiRequest(`/tasks/${taskId}`, { method: "GET" }, { token });
  },
  createTask(
    token: string,
    payload: {
      workspaceId: string;
      taskName: string;
      description: string;
      dueDate: string;
      assignedTo: string;
      priority?: TaskRecord["priority"];
      status?: TaskRecord["status"];
    }
  ): Promise<{ task: TaskRecord }> {
    if (isFirestoreTasksActive()) {
      return createFirestoreTask(token, payload).then((task) => ({ task }));
    }

    return apiRequest(
      "/tasks",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  updateTask(token: string, taskId: string, payload: Partial<TaskRecord>): Promise<{ task: TaskRecord }> {
    if (isFirestoreTasksActive()) {
      return updateFirestoreTask(token, taskId, payload).then((task) => ({ task }));
    }

    return apiRequest(
      `/tasks/${taskId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  removeTask(token: string, taskId: string): Promise<{ ok: true }> {
    if (isFirestoreTasksActive()) {
      return removeFirestoreTask(token, taskId).then(() => ({ ok: true as const }));
    }

    return apiRequest(`/tasks/${taskId}`, { method: "DELETE" }, { token });
  },
  subscribeTaskConversation(
    token: string,
    taskId: string,
    onData: (snapshot: TaskConversationSnapshot) => void,
    onError: (error: Error) => void
  ): () => void {
    if (isFirestoreTasksActive()) {
      return subscribeFirestoreTaskConversation(token, taskId, onData, onError);
    }

    let active = true;
    let lastSignature = "";
    const pull = () => {
      void tasksApi
        .getTask(token, taskId)
        .then((result) => {
          if (!active) {
            return;
          }
          const snapshot = buildLegacyConversationSnapshot(result.task);
          const signature = [
            snapshot.messages
              .map((item) => `${item.id}:${item.createdAt}:${item.messageType ?? "text"}:${item.text}:${item.fileUrl ?? ""}:${item.imageUrl ?? ""}`)
              .join("|"),
            snapshot.activities.map((item) => `${item.id}:${item.createdAt}:${item.message}`).join("|")
          ].join("||");
          if (signature === lastSignature) {
            return;
          }
          lastSignature = signature;
          onData(snapshot);
        })
        .catch((error) => {
          if (error instanceof Error) {
            onError(error);
            return;
          }
          onError(new Error(String(error ?? "Failed to subscribe task conversation.")));
        });
    };

    pull();
    const interval = setInterval(pull, 1200);
    return () => {
      active = false;
      clearInterval(interval);
    };
  },
  sendTaskMessage(token: string, taskId: string, text: string): Promise<{ id: string }> {
    return tasksApi.sendTaskRichMessage(token, taskId, { type: "text", text });
  },
  sendTaskRichMessage(token: string, taskId: string, payload: TaskOutgoingMessagePayload): Promise<{ id: string }> {
    const normalizedPayload = normalizeOutgoingMessagePayload(payload);
    if (isFirestoreTasksActive()) {
      return sendFirestoreTaskMessage(token, taskId, normalizedPayload);
    }

    if (normalizedPayload.type === "text") {
      const trimmed = String(normalizedPayload.text ?? "").trim();
      if (!trimmed) {
        return Promise.reject(new Error("Message is required."));
      }
      return tasksApi.addComment(token, taskId, trimmed).then(async (result) => {
        await tasksApi.addComment(token, taskId, toActivityComment(toMessageActivityText(normalizedPayload)));
        return { id: result.comment.id };
      });
    }

    if (normalizedPayload.type === "image" && !normalizedPayload.imageUrl) {
      return Promise.reject(new Error("Image URL is required."));
    }
    if (normalizedPayload.type === "image" && isDataUrl(normalizedPayload.imageUrl)) {
      return Promise.reject(new Error("Base64 image payload is not allowed. Upload file and send URL."));
    }
    if (normalizedPayload.type === "file" && (!normalizedPayload.fileUrl || !normalizedPayload.fileName)) {
      return Promise.reject(new Error("File URL and file name are required."));
    }
    if (normalizedPayload.type === "file" && isDataUrl(normalizedPayload.fileUrl)) {
      return Promise.reject(new Error("Base64 file payload is not allowed. Upload file and send URL."));
    }
    if (normalizedPayload.type === "poll" && (!normalizedPayload.question || normalizedPayload.options.length < 2)) {
      return Promise.reject(new Error("Poll question and at least 2 options are required."));
    }
    if (normalizedPayload.type === "poll-vote" && (!normalizedPayload.pollId || !normalizedPayload.optionId)) {
      return Promise.reject(new Error("Poll id and option id are required."));
    }

    return tasksApi.addComment(token, taskId, toMessageComment(normalizedPayload)).then(async (result) => {
      await tasksApi.addComment(token, taskId, toActivityComment(toMessageActivityText(normalizedPayload)));
      return { id: result.comment.id };
    });
  },
  deleteTaskMessage(token: string, taskId: string, messageId: string, source?: TaskMessageRecord["source"]): Promise<{ ok: true }> {
    if (isFirestoreTasksActive()) {
      return deleteFirestoreTaskMessage(token, taskId, messageId, source).then(() => ({ ok: true as const }));
    }

    const params = new URLSearchParams();
    if (source) {
      params.set("source", source);
    }
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<{ ok: true }>(`/tasks/${taskId}/messages/${messageId}${query}`, { method: "DELETE" }, { token }).then(async (result) => {
      await tasksApi.addComment(token, taskId, toActivityComment("Message deleted."));
      return result;
    });
  },
  setTaskTyping(token: string, taskId: string, isTyping: boolean): Promise<void> {
    if (isFirestoreTasksActive()) {
      return setFirestoreTaskTyping(token, taskId, isTyping);
    }

    return Promise.resolve();
  },
  setTaskReadReceipt(
    token: string,
    taskId: string,
    payload: { lastReadAt?: string; lastReadMessageId?: string }
  ): Promise<void> {
    if (isFirestoreTasksActive()) {
      return setFirestoreTaskReadReceipt(token, taskId, payload);
    }

    return Promise.resolve();
  },
  subscribeTaskTyping(
    token: string,
    taskId: string,
    onData: (rows: TaskTypingRecord[]) => void,
    onError: (error: Error) => void
  ): () => void {
    if (isFirestoreTasksActive()) {
      return subscribeFirestoreTaskTyping(token, taskId, onData, onError);
    }

    onData([]);
    return () => undefined;
  },
  subscribeTaskReadReceipts(
    token: string,
    taskId: string,
    onData: (rows: TaskReadReceiptRecord[]) => void,
    onError: (error: Error) => void
  ): () => void {
    if (isFirestoreTasksActive()) {
      return subscribeFirestoreTaskReadReceipts(token, taskId, onData, onError);
    }

    onData([]);
    return () => undefined;
  },
  subscribeTaskUnreadCount(
    token: string,
    taskId: string,
    userId: string,
    onData: (count: number) => void,
    onError: (error: Error) => void
  ): () => void {
    if (isFirestoreTasksActive()) {
      return subscribeFirestoreTaskUnreadCount(token, taskId, userId, onData, onError);
    }

    onData(0);
    return () => undefined;
  },
  listTaskNotifications(token: string): Promise<{ notifications: TaskNotificationRecord[] }> {
    if (isFirestoreTasksActive()) {
      return listFirestoreTaskNotifications(token).then((notifications) => ({ notifications }));
    }

    return apiRequest<{ notifications: TaskNotificationRecord[] }>("/notifications", { method: "GET" }, { token });
  },
  markTaskNotificationRead(token: string, notificationId: string): Promise<{ notification: TaskNotificationRecord }> {
    if (isFirestoreTasksActive()) {
      return markFirestoreTaskNotificationRead(token, notificationId).then((notification) => ({ notification }));
    }

    return apiRequest<{ notification: TaskNotificationRecord }>(
      `/notifications/${notificationId}/read`,
      { method: "PUT" },
      { token }
    );
  },
  markAllTaskNotificationsRead(token: string): Promise<{ ok: true }> {
    if (isFirestoreTasksActive()) {
      return markAllFirestoreTaskNotificationsRead(token).then(() => ({ ok: true as const }));
    }

    return apiRequest<{ ok: true }>("/notifications/read-all", { method: "POST" }, { token });
  },
  clearAllTaskNotifications(token: string): Promise<{ ok: true }> {
    if (isFirestoreTasksActive()) {
      return clearAllFirestoreTaskNotifications(token).then(() => ({ ok: true as const }));
    }

    return apiRequest<{ ok: true }>("/notifications/clear-all", { method: "POST" }, { token });
  },
  subscribeTaskNotifications(
    token: string,
    userId: string,
    onData: (rows: TaskNotificationRecord[]) => void,
    onError: (error: Error) => void
  ): () => void {
    if (isFirestoreTasksActive()) {
      return subscribeFirestoreTaskNotifications(token, userId, onData, onError);
    }

    let active = true;
    let previousSignature = "";
    const normalizedUserId = String(userId ?? "").trim();
    const pull = () => {
      void tasksApi
        .listTaskNotifications(token)
        .then((result) => {
          if (!active) {
            return;
          }
          const rows = result.notifications.filter((item) => item.userId === normalizedUserId);
          const signature = rows
            .map((item) => `${item.id}:${item.readAt ?? ""}:${item.createdAt}`)
            .join("|");
          if (signature === previousSignature) {
            return;
          }
          previousSignature = signature;
          onData(rows);
        })
        .catch((error) => {
          if (error instanceof Error) {
            onError(error);
            return;
          }
          onError(new Error(String(error ?? "Failed to load task notifications.")));
        });
    };

    pull();
    const interval = setInterval(pull, 2000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  },
  addComment(token: string, taskId: string, comment: string): Promise<{ comment: { id: string; comment: string } }> {
    if (isFirestoreTasksActive()) {
      return addFirestoreTaskComment(token, taskId, comment).then((entry) => ({ comment: { id: entry.id, comment: entry.comment } }));
    }

    return apiRequest(
      `/tasks/${taskId}/comments`,
      {
        method: "POST",
        body: JSON.stringify({ comment })
      },
      { token }
    );
  }
};
