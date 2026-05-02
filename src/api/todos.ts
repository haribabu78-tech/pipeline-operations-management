import { apiRequest } from "./client";
import {
  createFirestoreTodo,
  isFirestoreTodosActive,
  listFirestoreTodos,
  removeFirestoreTodo,
  updateFirestoreTodo
} from "./todos-firestore";
import { TodoRecord } from "./types";

export const todosApi = {
  list(
    token: string,
    query?: { status?: TodoRecord["status"]; assignee?: string; q?: string }
  ): Promise<{ todos: TodoRecord[] }> {
    if (isFirestoreTodosActive()) {
      return listFirestoreTodos(token, query).then((todos) => ({ todos }));
    }

    const params = new URLSearchParams();
    if (query?.status) params.set("status", query.status);
    if (query?.assignee) params.set("assignee", query.assignee);
    if (query?.q) params.set("q", query.q);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest(`/todos${suffix}`, { method: "GET" }, { token });
  },
  create(
    token: string,
    payload: { title: string; assignedTo?: string; status?: TodoRecord["status"]; dueDate?: string }
  ): Promise<{ todo: TodoRecord }> {
    if (isFirestoreTodosActive()) {
      return createFirestoreTodo(token, payload).then((todo) => ({ todo }));
    }

    return apiRequest(
      "/todos",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  update(
    token: string,
    todoId: string,
    payload: Partial<{ title: string; assignedTo: string; status: TodoRecord["status"]; dueDate?: string }>
  ): Promise<{ todo: TodoRecord }> {
    if (isFirestoreTodosActive()) {
      return updateFirestoreTodo(token, todoId, payload).then((todo) => ({ todo }));
    }

    return apiRequest(
      `/todos/${todoId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  remove(token: string, todoId: string): Promise<{ message: string }> {
    if (isFirestoreTodosActive()) {
      return removeFirestoreTodo(token, todoId).then(() => ({ message: "Todo deleted." }));
    }

    return apiRequest(`/todos/${todoId}`, { method: "DELETE" }, { token });
  }
};
