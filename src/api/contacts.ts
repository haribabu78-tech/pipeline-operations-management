import { apiRequest } from "./client";
import {
  createFirestoreContact,
  isFirestoreContactsActive,
  listFirestoreContacts,
  removeFirestoreContact,
  updateFirestoreContact
} from "./contacts-firestore";
import { ContactRecord } from "./types";

export const contactsApi = {
  list(token: string, query?: { q?: string }): Promise<{ contacts: ContactRecord[] }> {
    if (isFirestoreContactsActive()) {
      return listFirestoreContacts(token, query).then((contacts) => ({ contacts }));
    }

    const params = new URLSearchParams();
    if (query?.q) params.set("q", query.q);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest(`/contacts${suffix}`, { method: "GET" }, { token });
  },
  create(
    token: string,
    payload: { name: string; phone: string; email?: string; notes?: string }
  ): Promise<{ contact: ContactRecord }> {
    if (isFirestoreContactsActive()) {
      return createFirestoreContact(token, payload).then((contact) => ({ contact }));
    }

    return apiRequest(
      "/contacts",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  update(
    token: string,
    contactId: string,
    payload: Partial<{ name: string; phone: string; email?: string; notes?: string }>
  ): Promise<{ contact: ContactRecord }> {
    if (isFirestoreContactsActive()) {
      return updateFirestoreContact(token, contactId, payload).then((contact) => ({ contact }));
    }

    return apiRequest(
      `/contacts/${contactId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  remove(token: string, contactId: string): Promise<{ message: string }> {
    if (isFirestoreContactsActive()) {
      return removeFirestoreContact(token, contactId).then(() => ({ message: "Contact deleted." }));
    }

    return apiRequest(`/contacts/${contactId}`, { method: "DELETE" }, { token });
  }
};
