import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { leadsApi } from "../../../api/leads";
import { SuperfoneEventRecord } from "../../../api/types";
import { readClampedNumberSearchParam, readSearchParam, updateSearchParams } from "../../../lib/search-params";
import type { LeadsView } from "../types";

interface UseSuperfoneDataParams {
  view: LeadsView;
  token: string | undefined;
  canManageSuperfone: boolean;
}

export const useSuperfoneData = ({ view, token, canManageSuperfone }: UseSuperfoneDataParams) => {
  const [searchParams, setSearchParams] = useSearchParams();

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const [superfoneEvents, setSuperfoneEvents] = useState<SuperfoneEventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Search-param driven filters
  // ---------------------------------------------------------------------------
  const sfPhone = readSearchParam(searchParams, "sfPhone");
  const sfFrom = readSearchParam(searchParams, "sfFrom");
  const sfTo = readSearchParam(searchParams, "sfTo");
  const sfLimit = readClampedNumberSearchParam(searchParams, "sfLimit", 200, { min: 1, max: 500 });

  const superfoneQuery = useMemo(
    () => ({
      limit: sfLimit,
      phone: sfPhone || undefined,
      from: sfFrom || undefined,
      to: sfTo || undefined
    }),
    [sfLimit, sfPhone, sfFrom, sfTo]
  );

  // ---------------------------------------------------------------------------
  // Fetch
  // ---------------------------------------------------------------------------
  const fetchSuperfoneEventsData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!token || !canManageSuperfone) {
        return;
      }

      if (!options?.silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const result = await leadsApi.getSuperfoneDashboardData(token, superfoneQuery);
        setSuperfoneEvents(result.events.events);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load Superfone events.");
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [token, canManageSuperfone, superfoneQuery]
  );

  // ---------------------------------------------------------------------------
  // Initial load when view becomes "superfone"
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (view !== "superfone" || !token || !canManageSuperfone) {
      return;
    }

    void fetchSuperfoneEventsData();
  }, [view, token, canManageSuperfone, fetchSuperfoneEventsData]);

  // ---------------------------------------------------------------------------
  // Auto-polling every 10 seconds
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (view !== "superfone" || !token || !canManageSuperfone) {
      return;
    }

    const intervalId = window.setInterval(() => {
      void fetchSuperfoneEventsData({ silent: true });
    }, 10_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [view, token, canManageSuperfone, fetchSuperfoneEventsData]);

  // ---------------------------------------------------------------------------
  // Filter setter
  // ---------------------------------------------------------------------------
  const onSetSuperfoneFilter = useCallback(
    (key: string, value: string) => {
      setSearchParams(updateSearchParams(searchParams, { [key]: value }));
    },
    [searchParams, setSearchParams]
  );

  // ---------------------------------------------------------------------------
  // Return
  // ---------------------------------------------------------------------------
  return {
    superfoneEvents,
    loading,
    error,
    fetchSuperfoneEventsData,
    onSetSuperfoneFilter
  };
};
