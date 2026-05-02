import { FormEvent, useEffect, useMemo, useState } from "react";
import { listBranchActivityCatalog } from "../../api/activity-catalog-firestore";
import { lookupAsquareCustomerByPhone } from "../../api/asquare-customer-lookup";
import {
  ADMIN_LOCATIONS,
  AsquareBooking,
  AsquareBookingActivity,
  asquareBookingsApi
} from "../../api/asquare-bookings";
import { ActivityCatalogRecord } from "../../api/types";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { useAuth } from "../../features/auth/auth-context";

const ITEMS_PER_PAGE = 20;
const ASQUARE_WEB_BASE_URL =
  (import.meta.env.VITE_ASQUARE_APP_BASE_URL as string | undefined)?.trim().replace(/\/+$/, "") || "https://asquaregokarting.com";
const INTERAKT_PAYMENT_REQUEST_HEADER_IMAGE_URL =
  (import.meta.env.VITE_INTERAKT_PAYMENT_REQUEST_HEADER_IMAGE_URL as string | undefined)?.trim() || "";

const formatDateInput = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const formatCurrency = (value: number): string => `INR ${Math.round(value || 0).toLocaleString("en-IN")}`;
const normalizeRole = (role?: string): string => role?.trim().toLowerCase() || "";
const isHelicopter = (booking: AsquareBooking): boolean =>
  (booking.items || []).some((item) => String(item.activity?.name ?? "").toLowerCase().includes("helicopter"));
const getCatalogPrice = (activity: ActivityCatalogRecord, branchKey: string): number =>
  Math.max(0, Number(activity.branchPrices[branchKey] ?? Object.values(activity.branchPrices)[0] ?? 0));
const formatCatalogMetric = (activity: ActivityCatalogRecord): string => {
  if (typeof activity.laps === "number" && activity.laps > 0) {
    return `${activity.laps} laps`;
  }
  const duration = Math.max(0, Math.floor(Number(activity.durationMinutes ?? 0) || 0));
  return duration > 0 ? `${duration} min` : "Flexible";
};
const toBookableCatalogActivity = (activity: ActivityCatalogRecord, branchKey: string): AsquareBookingActivity => {
  const base: AsquareBookingActivity = {
    id: activity.id,
    apiId: activity.legacyActivityId ?? activity.id,
    name: activity.bookingName ?? activity.name,
    category: activity.subGameName ?? activity.subcategory ?? activity.gameName ?? activity.category ?? "General",
    basePrice: getCatalogPrice(activity, branchKey),
    duration: Math.max(1, Math.floor(Number(activity.durationMinutes ?? 0) || 1)),
    available: activity.status === "Active"
  };
  if (activity.description) base.description = activity.description;
  const image = activity.imageUrl ?? activity.image;
  if (image) base.image = image;
  if (activity.locationKeys) base.locationIds = activity.locationKeys;
  return base;
};

const BookingsModule = () => {
  const { session } = useAuth();
  const role = normalizeRole(session?.user.role);
  const actor = {
    id: session?.user.id || "unknown",
    name: session?.user.name || "Unknown",
    role
  };

  const canSendBookingLinks = ["owner", "admin", "cashier", "telecaller"].includes(role);
  const canManageAdvanced = !["thirdparty", "telecaller"].includes(role);
  const canDelete = ["owner", "admin"].includes(role);
  const canBulkDelete = !["thirdparty", "telecaller", "cashier"].includes(role);

  const [bookings, setBookings] = useState<AsquareBooking[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [activeLocation, setActiveLocation] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [gameFilter, setGameFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [checkInFilter, setCheckInFilter] = useState("all");
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" }>({
    key: "createdAt",
    direction: "desc"
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedBookings, setSelectedBookings] = useState<Set<string>>(new Set());

  const [createLocation, setCreateLocation] = useState("vizag");
  const [createDate, setCreateDate] = useState(formatDateInput(new Date()));
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [activityCatalog, setActivityCatalog] = useState<ActivityCatalogRecord[]>([]);
  const [selectedActivityIds, setSelectedActivityIds] = useState<string[]>([]);
  const [activityQty, setActivityQty] = useState<Record<string, number>>({});
  const [activitySearchTerm, setActivitySearchTerm] = useState("");
  const [activityCategoryFilter, setActivityCategoryFilter] = useState("all");
  const [activeCatalogGameKey, setActiveCatalogGameKey] = useState<string | null>(null);
  const [activeCatalogSubGameKey, setActiveCatalogSubGameKey] = useState<string | null>(null);
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false);
  const [customerLookupMessage, setCustomerLookupMessage] = useState<string | null>(null);
  const [customerNameEdited, setCustomerNameEdited] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const [discountPercent, setDiscountPercent] = useState<0 | 5 | 10 | 15>(0);
  const activeBranchKey = useMemo(() => asquareBookingsApi.locationToBranchId(createLocation), [createLocation]);
  const normalizedCustomerPhone = useMemo(() => asquareBookingsApi.normalizePhone(customerPhone), [customerPhone]);

  const patchBooking = (bookingId: string, updates: Partial<AsquareBooking>) => {
    setBookings((current) => current.map((booking) => (booking.id === bookingId ? { ...booking, ...updates } : booking)));
  };

  const applyUpdate = async (booking: AsquareBooking, updates: Partial<AsquareBooking>, message: string) => {
    const ok = await asquareBookingsApi.updateBooking(booking.id, booking.userId, updates);
    if (!ok) {
      setError(`Failed to update booking ${booking.id}.`);
      return;
    }
    patchBooking(booking.id, updates);
    setSuccess(message);
  };

  const loadBookings = async () => {
    setLoading(true);
    setError(null);
    try {
      const locationId = activeLocation === "all" ? undefined : activeLocation;
      const data = await asquareBookingsApi.listAdminBookings(locationId);
      const now = Date.now();
      const staleMs = 12 * 60 * 60 * 1000;

      for (const booking of data) {
        if (booking.paymentStatus === "pending" || booking.bookingStatus === "pending") {
          const createdAt = new Date(booking.createdAt).getTime();
          const expiredLink = String(booking.paymentLinkStatus ?? "").toLowerCase() === "expired";
          if (now - createdAt > staleMs || expiredLink) {
            booking.paymentStatus = "failed";
            booking.bookingStatus = "cancelled";
            void asquareBookingsApi
              .updateBooking(booking.id, booking.userId, { paymentStatus: "failed", bookingStatus: "cancelled" })
              .then(() =>
                asquareBookingsApi.triggerPaymentFailedNotification(
                  booking.id,
                  String(booking.userPhone ?? ""),
                  String(booking.userDisplayName ?? "Customer")
                )
              )
              .catch((reason) => console.error("Auto fail pending booking failed:", reason));
          }
        }
      }

      setBookings(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to load bookings.");
    } finally {
      setLoading(false);
    }
  };

  const loadActivities = async () => {
    setActivitiesLoading(true);
    try {
      const token = session?.token;
      if (!token) {
        setActivityCatalog([]);
        setSelectedActivityIds([]);
        return;
      }

      const activities = await listBranchActivityCatalog(activeBranchKey);
      const activeActivities = activities
        .filter((activity) => activity.status === "Active")
        .sort((left, right) => {
          const gameCompare = String(left.gameName ?? left.category ?? "").localeCompare(String(right.gameName ?? right.category ?? ""));
          if (gameCompare !== 0) {
            return gameCompare;
          }
          const subGameCompare = String(left.subGameName ?? left.subcategory ?? "").localeCompare(String(right.subGameName ?? right.subcategory ?? ""));
          if (subGameCompare !== 0) {
            return subGameCompare;
          }
          return String(left.variantLabel ?? left.name).localeCompare(String(right.variantLabel ?? right.name));
        });

      setActivityCatalog(activeActivities);
      const validIds = new Set(activeActivities.map((activity) => activity.id));
      setSelectedActivityIds((current) => current.filter((id) => validIds.has(id) && Math.max(0, Math.floor(activityQty[id] ?? 0)) > 0));
    } catch (reason) {
      setActivityCatalog([]);
      setError(reason instanceof Error ? reason.message : "Failed to load activities.");
    } finally {
      setActivitiesLoading(false);
    }
  };

  useEffect(() => {
    void loadBookings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLocation]);

  useEffect(() => {
    void loadActivities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchKey, createDate, session?.token]);

  useEffect(() => {
    setCustomerLookupMessage(null);
    setCustomerNameEdited(false);
  }, [normalizedCustomerPhone]);

  useEffect(() => {
    if (normalizedCustomerPhone.length !== 10) {
      setCustomerLookupLoading(false);
      if (!normalizedCustomerPhone) {
        setCustomerLookupMessage(null);
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setCustomerLookupLoading(true);
      void lookupAsquareCustomerByPhone(normalizedCustomerPhone)
        .then((record) => {
          if (cancelled) {
            return;
          }
          if (!record) {
            setCustomerLookupMessage("No linked Asquare customer found for this mobile number.");
            return;
          }

          const canAutofillName = !customerNameEdited || !customerName.trim();
          if (canAutofillName && record.name.trim()) {
            setCustomerName(record.name.trim());
          }
          if (!customerEmail.trim() && record.email?.trim()) {
            setCustomerEmail(record.email.trim());
          }
          setCustomerLookupMessage(`Customer matched from Asquare account: ${record.name}`);
        })
        .catch((reason) => {
          if (!cancelled) {
            setCustomerLookupMessage(reason instanceof Error ? reason.message : "Customer lookup failed.");
          }
        })
        .finally(() => {
          if (!cancelled) {
            setCustomerLookupLoading(false);
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerNameEdited, normalizedCustomerPhone]);

  useEffect(() => {
    setSelectedBookings(new Set());
    setCurrentPage(1);
  }, [searchTerm, dateFilter, gameFilter, statusFilter, checkInFilter, activeLocation]);

  const uniqueGames = useMemo(
    () =>
      Array.from(new Set(bookings.flatMap((b) => (b.items || []).map((i) => String(i.activity?.name ?? "")).filter(Boolean)))).sort(),
    [bookings]
  );

  const filteredBookings = useMemo(() => {
    const allowed = role === "thirdparty" ? bookings.filter((booking) => isHelicopter(booking)) : bookings;
    return allowed
      .filter((booking) => {
        const searchLower = searchTerm.toLowerCase();
        const matchesSearch =
          booking.id.toLowerCase().includes(searchLower) ||
          booking.userId.toLowerCase().includes(searchLower) ||
          String(booking.userDisplayName ?? "").toLowerCase().includes(searchLower) ||
          String(booking.userPhone ?? "").includes(searchLower);
        const matchesDate = !dateFilter || formatDateInput(new Date(booking.sessionDate)) === dateFilter;
        const matchesGame =
          gameFilter === "all" || (booking.items || []).some((item) => String(item.activity?.name ?? "") === gameFilter);
        const matchesStatus = statusFilter === "all" || booking.bookingStatus === statusFilter;
        const matchesCheckIn =
          checkInFilter === "all" ||
          (checkInFilter === "pending"
            ? !booking.checkInStatus || booking.checkInStatus === "pending"
            : booking.checkInStatus === checkInFilter);
        return matchesSearch && matchesDate && matchesGame && matchesStatus && matchesCheckIn;
      })
      .sort((a, b) => {
        const direction = sortConfig.direction === "asc" ? 1 : -1;
        if (sortConfig.key === "amount") return (a.finalAmount - b.finalAmount) * direction;
        if (sortConfig.key === "id") return a.id.localeCompare(b.id) * direction;
        if (sortConfig.key === "bookingStatus") return a.bookingStatus.localeCompare(b.bookingStatus) * direction;
        if (sortConfig.key === "scheduledDate") {
          return (new Date(a.sessionDate).getTime() - new Date(b.sessionDate).getTime()) * direction;
        }
        return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * direction;
      });
  }, [bookings, role, searchTerm, dateFilter, gameFilter, statusFilter, checkInFilter, sortConfig]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / ITEMS_PER_PAGE));
  const page = Math.min(currentPage, totalPages);
  const paged = filteredBookings.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const activityCategories = useMemo(
    () =>
      Array.from(new Set(activityCatalog.map((activity) => String(activity.gameName ?? activity.category ?? "").trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [activityCatalog]
  );

  const normalizedActivitySearch = useMemo(() => activitySearchTerm.trim().toLowerCase(), [activitySearchTerm]);

  const visibleCatalogActivities = useMemo(
    () =>
      activityCatalog.filter((activity) => {
        const gameName = String(activity.gameName ?? activity.category ?? "");
        const subGameName = String(activity.subGameName ?? activity.subcategory ?? "");
        const variantName = String(activity.variantLabel ?? activity.name ?? "");
        const matchesCategory = activityCategoryFilter === "all" || gameName === activityCategoryFilter;
        const searchBlob = `${gameName} ${subGameName} ${variantName} ${activity.bookingName ?? ""} ${(activity.badges ?? []).join(" ")}`.toLowerCase();
        const matchesSearch = !normalizedActivitySearch || searchBlob.includes(normalizedActivitySearch);
        return matchesCategory && matchesSearch;
      }),
    [activityCatalog, activityCategoryFilter, normalizedActivitySearch]
  );

  const groupedCatalogActivities = useMemo(
    () =>
      visibleCatalogActivities.reduce<
        Array<{
          key: string;
          title: string;
          imageUrl?: string;
          subGames: Array<{ key: string; title: string; activities: ActivityCatalogRecord[] }>;
        }>
      >((groups, activity) => {
        const gameKey = String(activity.gameId ?? activity.gameName ?? activity.category ?? activity.id);
        const gameTitle = String(activity.gameName ?? activity.category ?? "Game");
        const subGameKey = String(activity.subGameId ?? activity.subGameName ?? activity.subcategory ?? "general");
        const subGameTitle = String(activity.subGameName ?? activity.subcategory ?? "General");
        const existingGame = groups.find((group) => group.key === gameKey);
        if (!existingGame) {
          groups.push({
            key: gameKey,
            title: gameTitle,
            imageUrl: activity.imageUrl ?? activity.image,
            subGames: [{ key: subGameKey, title: subGameTitle, activities: [activity] }]
          });
          return groups;
        }
        const existingSubGame = existingGame.subGames.find((subGame) => subGame.key === subGameKey);
        if (!existingSubGame) {
          existingGame.subGames.push({ key: subGameKey, title: subGameTitle, activities: [activity] });
        } else {
          existingSubGame.activities.push(activity);
        }
        return groups;
      }, []),
    [visibleCatalogActivities]
  );

  const activeCatalogGroup = useMemo(
    () => groupedCatalogActivities.find((group) => group.key === activeCatalogGameKey) ?? null,
    [groupedCatalogActivities, activeCatalogGameKey]
  );

  const activeCatalogSubGame = useMemo(() => {
    if (!activeCatalogGroup || !activeCatalogSubGameKey) return null;
    return activeCatalogGroup.subGames.find((subGame) => subGame.key === activeCatalogSubGameKey) ?? null;
  }, [activeCatalogGroup, activeCatalogSubGameKey]);

  useEffect(() => {
    if (activityCategoryFilter !== "all" && !activityCategories.includes(activityCategoryFilter)) {
      setActivityCategoryFilter("all");
    }
  }, [activityCategories, activityCategoryFilter]);

  useEffect(() => {
    if (activeCatalogGameKey && !activeCatalogGroup) {
      setActiveCatalogGameKey(null);
      setActiveCatalogSubGameKey(null);
    }
  }, [activeCatalogGameKey, activeCatalogGroup]);

  useEffect(() => {
    if (!activeCatalogGameKey && activeCatalogSubGameKey) {
      setActiveCatalogSubGameKey(null);
      return;
    }
    if (activeCatalogSubGameKey && !activeCatalogSubGame) {
      setActiveCatalogSubGameKey(null);
    }
  }, [activeCatalogGameKey, activeCatalogSubGameKey, activeCatalogSubGame]);

  const selectedActivities = useMemo(
    () => activityCatalog.filter((activity) => selectedActivityIds.includes(activity.id)),
    [activityCatalog, selectedActivityIds]
  );

  const totalAmount = useMemo(
    () =>
      selectedActivities.reduce((sum, activity) => {
        const qty = Math.max(1, Math.floor(activityQty[activity.id] ?? 1));
        return sum + getCatalogPrice(activity, activeBranchKey) * qty;
      }, 0),
    [activeBranchKey, selectedActivities, activityQty]
  );
  const discountAmount = Math.round(totalAmount * discountPercent / 100);
  const finalAmount = totalAmount - discountAmount;

  const increaseActivityQty = (activityId: string, currentQty: number) => {
    const safeQty = Math.max(0, Math.floor(currentQty));
    const nextQty = safeQty + 1;
    setActivityQty((current) => ({ ...current, [activityId]: nextQty }));
    setSelectedActivityIds((current) => (current.includes(activityId) ? current : [...current, activityId]));
  };

  const decreaseActivityQty = (activityId: string, currentQty: number) => {
    const safeQty = Math.max(0, Math.floor(currentQty));
    const nextQty = Math.max(0, safeQty - 1);
    setActivityQty((current) => ({ ...current, [activityId]: nextQty }));
    setSelectedActivityIds((current) => (nextQty === 0 ? current.filter((id) => id !== activityId) : current));
  };

  const handleBulkDelete = async () => {
    if (!selectedBookings.size) return;
    if (!window.confirm(`Delete ${selectedBookings.size} bookings? This cannot be undone.`)) return;

    setLoading(true);
    const deleted = new Set<string>();
    for (const bookingId of selectedBookings) {
      const booking = bookings.find((entry) => entry.id === bookingId);
      if (!booking) continue;
      const ok = await asquareBookingsApi.deleteBooking(booking.id, booking.userId, actor);
      if (ok) deleted.add(booking.id);
    }
    setBookings((current) => current.filter((entry) => !deleted.has(entry.id)));
    setSelectedBookings(new Set());
    setLoading(false);
    setSuccess(`Deleted ${deleted.size} bookings.`);
  };

  const handleEditReschedule = async (booking: AsquareBooking) => {
    const nextDate = window.prompt("New session date (YYYY-MM-DD):", formatDateInput(new Date(booking.sessionDate)));
    if (!nextDate) return;
    const nextLocation = window.prompt("New location ID:", booking.locationId) || booking.locationId;
    await applyUpdate(booking, { sessionDate: new Date(`${nextDate}T00:00:00`), locationId: nextLocation }, `Rescheduled ${booking.id}.`);

    const oldDate = new Date(booking.sessionDate).toLocaleDateString("en-IN");
    const newDate = new Date(`${nextDate}T00:00:00`).toLocaleDateString("en-IN");
    void asquareBookingsApi.logRescheduleEvent(
      booking.id,
      { sessionDate: booking.sessionDate, locationId: booking.locationId },
      { sessionDate: nextDate, locationId: nextLocation },
      actor
    );
    void asquareBookingsApi.triggerRescheduleNotification(
      booking.id,
      oldDate,
      newDate,
      ADMIN_LOCATIONS.find((location) => location.id === nextLocation)?.name || nextLocation,
      String(booking.userPhone ?? ""),
      String(booking.userDisplayName ?? "Customer")
    );
  };

  const handleEditQuantity = async (booking: AsquareBooking) => {
    const currentQty = Math.max(1, Math.floor(booking.items[0]?.quantity || 1));
    const rawQty = window.prompt("New quantity:", String(currentQty));
    if (!rawQty) return;
    const nextQty = Math.max(1, Number.parseInt(rawQty, 10) || currentQty);
    if (nextQty === currentQty || booking.items.length === 0) return;

    const items = [...booking.items];
    const first = items[0];
    const unitPrice = Number(first.price || first.activity?.basePrice || 0);
    items[0] = { ...first, quantity: nextQty };

    const oldTotal = currentQty * unitPrice;
    const inferredDiscount = oldTotal - Number(booking.finalAmount || oldTotal);
    const newTotal = nextQty * unitPrice;
    const newFinal = Math.max(0, newTotal - inferredDiscount);

    await applyUpdate(booking, { items, totalAmount: newTotal, finalAmount: newFinal }, `Updated quantity for ${booking.id}.`);
  };

  const handleEditAll = async (booking: AsquareBooking) => {
    const status = window.prompt("Booking status:", booking.bookingStatus) || booking.bookingStatus;
    const paymentStatus = window.prompt("Payment status:", booking.paymentStatus) || booking.paymentStatus;
    const paymentMethod = window.prompt("Payment method:", booking.paymentMethod || "cash") || booking.paymentMethod || "cash";
    const checkInStatus = window.prompt("Check-in status:", booking.checkInStatus || "pending") || booking.checkInStatus || "pending";

    await applyUpdate(
      booking,
      {
        bookingStatus: status as AsquareBooking["bookingStatus"],
        paymentStatus: paymentStatus as AsquareBooking["paymentStatus"],
        paymentMethod,
        checkInStatus: checkInStatus as AsquareBooking["checkInStatus"]
      },
      `Updated ${booking.id}.`
    );

    if (paymentStatus === "completed") {
      void asquareBookingsApi.confirmRazorpayOrder({
        orderNumber: booking.id,
        razorpayPaymentId: String(booking.paymentId ?? ""),
        razorpayOrderId: String(booking.razorpayOrderId ?? "")
      });
    }
  };

  const handleScanBoarding = async () => {
    const payload = window.prompt("Scan payload or booking ID:");
    if (!payload) return;

    const cleaned = payload.trim();
    const bookingId = cleaned.includes(":") ? cleaned.split(":")[1] || "" : cleaned;
    if (!bookingId) {
      setError("Invalid scan payload.");
      return;
    }

    const booking = bookings.find((entry) => entry.id === bookingId);
    if (!booking) return setError("Booking not found.");
    if (booking.bookingStatus === "cancelled") return setError(`Booking ${booking.id} is cancelled.`);
    if (booking.checkInStatus === "boarded") return setError(`Booking ${booking.id} already boarded.`);
    if (!window.confirm(`Mark ${booking.id} as boarded?`)) return;

    await applyUpdate(booking, { checkInStatus: "boarded" }, `Boarded ${booking.id}.`);
  };

  const handleSendLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!canSendBookingLinks) return setError("Your role does not have permission to create booking links.");

    const name = customerName.trim();
    const phone = asquareBookingsApi.normalizePhone(customerPhone);
    if (!name) return setError("Customer name is required.");
    if (phone.length !== 10) return setError("Enter a valid 10-digit mobile number.");
    if (!selectedActivities.length) return setError("Select at least one activity.");
    if (!window.confirm("Create pending booking and send Razorpay payment link?")) return;

    const items = selectedActivities.map((activity) => {
      const qty = Math.max(1, Math.floor(activityQty[activity.id] ?? 1));
      const bookableActivity = toBookableCatalogActivity(activity, activeBranchKey);
      const price = Number(bookableActivity.basePrice ?? 0);
      return {
        activity: { ...bookableActivity, available: true },
        quantity: qty,
        duration: Number(bookableActivity.duration ?? 15),
        date: createDate,
        timeSlot: "Flexible",
        price
      };
    });

    setSendingLink(true);
    try {
      const orderNumber = await asquareBookingsApi.createPendingBooking({
        userId: `offline_${phone}`,
        locationId: createLocation,
        items,
        totalAmount,
        discountAmount,
        finalAmount,
        paymentMethod: "link",
        mobile: phone,
        name,
        email: customerEmail.trim() || "offline@pipeline.local",
        scheduleDate: createDate,
        adminId: actor.id,
        adminName: actor.name,
        adminRole: actor.role
      });

      const linkResult = await asquareBookingsApi.sendPaymentLink(
        orderNumber,
        undefined,
        INTERAKT_PAYMENT_REQUEST_HEADER_IMAGE_URL
      );
      if (!linkResult.success) {
        setError(`Booking ${orderNumber} created, but link failed: ${linkResult.message || "Unknown error"}`);
      } else {
        setSuccess(`Booking ${orderNumber} created and payment link triggered.`);

        // Send Interakt WhatsApp payment request template
        const firstActivity = selectedActivities[0];
        if (firstActivity && linkResult.link) {
          void asquareBookingsApi.triggerInteraktPaymentRequest({
            orderNumber,
            customerName: name,
            activityName: firstActivity.bookingName ?? firstActivity.name,
            bookingDate: new Date(createDate).toLocaleDateString("en-IN"),
            locationName: ADMIN_LOCATIONS.find((location) => location.id === createLocation)?.name || createLocation,
            paymentAmount: formatCurrency(finalAmount),
            paymentLink: linkResult.link
          }).catch((error) => {
            console.error("Failed to send Interakt payment request:", error);
            setError(`WhatsApp payment request failed: ${error instanceof Error ? error.message : "Unknown error"}`);
          });
        }
      }

      setCustomerName("");
      setCustomerPhone("");
      setCustomerEmail("");
      setCustomerLookupMessage(null);
      setCustomerNameEdited(false);
      setSelectedActivityIds([]);
      setActivityQty({});
      setDiscountPercent(0);
      await loadBookings();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to create booking.");
    } finally {
      setSendingLink(false);
    }
  };

  if (!session) return null;

  return (
    <ModulePageLayout
      moduleTab="Bookings"
      title="Bookings Operations"
      subtitle="Pipeline uses main Asquare booking records and Razorpay link workflow."
      breadcrumbs={["Pipeline", "Bookings", "Operations"]}
    >
      {error ? <p className="rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p> : null}
      {success ? <p className="rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">{success}</p> : null}

      <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold text-text">Create Booking Link</h3>
            <p className="mt-1 text-sm text-muted">Pull customer identity from the website API, then build a branch-aware activity cart from Firestore.</p>
          </div>
          <a
            href={ASQUARE_WEB_BASE_URL}
            target="_blank"
            rel="noreferrer"
            className="ui-btn ui-btn-neutral min-h-9 px-3 py-1.5 text-xs"
          >
            Open Asquare
          </a>
        </div>

        <form onSubmit={(event) => void handleSendLink(event)} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-5">
            <select value={createLocation} onChange={(event) => setCreateLocation(event.target.value)} className="ui-field min-h-11">
              {ADMIN_LOCATIONS.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
            <input type="date" value={createDate} onChange={(event) => setCreateDate(event.target.value)} className="ui-field min-h-11" />
            <div className="lg:col-span-2">
              <input
                type="tel"
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                placeholder="10-digit mobile"
                className="ui-field min-h-11 w-full"
              />
              <p className="mt-1 text-xs text-muted">
                {customerLookupLoading
                  ? "Checking website customer profile..."
                  : customerLookupMessage ?? "Customer name will auto-fill when the phone exists in the website account database."}
              </p>
            </div>
            <input
              type="text"
              value={customerName}
              onChange={(event) => {
                setCustomerName(event.target.value);
                setCustomerNameEdited(true);
              }}
              placeholder="Customer name"
              className="ui-field min-h-11"
            />
          </div>

          <input
            type="email"
            value={customerEmail}
            onChange={(event) => setCustomerEmail(event.target.value)}
            placeholder="Email (optional)"
            className="ui-field min-h-11 w-full"
          />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr,0.95fr]">
            <div className="rounded-2xl border border-border bg-panel/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.09em] text-muted">Activity Catalog</p>
                  <p className="mt-1 text-sm text-muted">Showing {ADMIN_LOCATIONS.find((location) => location.id === createLocation)?.name} pricing for {createDate}.</p>
                </div>
                <div className="rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent">
                  Branch {activeBranchKey}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[1.5fr,1fr]">
                <input
                  type="text"
                  value={activitySearchTerm}
                  onChange={(event) => setActivitySearchTerm(event.target.value)}
                  placeholder="Search game, sub game, or variant"
                  className="ui-field min-h-10"
                />
                <select
                  value={activityCategoryFilter}
                  onChange={(event) => setActivityCategoryFilter(event.target.value)}
                  className="ui-field min-h-10"
                >
                  <option value="all">All Games</option>
                  {activityCategories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActivityCategoryFilter("all")}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    activityCategoryFilter === "all" ? "border-accent/50 bg-accent/10 text-accent" : "border-border bg-surface text-muted"
                  }`}
                >
                  All
                </button>
                {activityCategories.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setActivityCategoryFilter(category)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      activityCategoryFilter === category ? "border-accent/50 bg-accent/10 text-accent" : "border-border bg-surface text-muted"
                    }`}
                  >
                    {category}
                  </button>
                ))}
              </div>

              <div className="mt-4 space-y-4">
                {activitiesLoading ? (
                  <p className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">Loading Firestore activity catalog...</p>
                ) : groupedCatalogActivities.length === 0 ? (
                  <p className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">No activities matched this search or game filter.</p>
                ) : activeCatalogGroup ? (
                  <section className="rounded-2xl border border-border bg-surface/90 transition-all duration-200">
                    <div className="border-b border-border bg-panel/60 px-5 py-4">
                      <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeCatalogSubGame) {
                              setActiveCatalogSubGameKey(null);
                              return;
                            }
                            setActiveCatalogGameKey(null);
                            setActiveCatalogSubGameKey(null);
                          }}
                          className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text transition hover:border-accent/40 hover:text-accent"
                        >
                          Back
                        </button>
                        <span>Activity Catalog</span>
                        <span className="text-muted">→</span>
                        <span className="font-semibold text-text">{activeCatalogGroup.title}</span>
                        {activeCatalogSubGame ? (
                          <>
                            <span className="text-muted">→</span>
                            <span className="font-semibold text-text">{activeCatalogSubGame.title}</span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div
                      key={activeCatalogSubGame ? `${activeCatalogGroup.key}:${activeCatalogSubGame.key}` : activeCatalogGroup.key}
                      className="p-5 transition-all duration-200 md:p-6"
                    >
                      {activeCatalogSubGame ? (
                        <>
                          <div className="mb-5 flex items-center justify-between gap-3">
                            <div>
                              <h4 className="text-lg font-semibold text-text">{activeCatalogSubGame.title}</h4>
                              <p className="text-xs text-muted">{activeCatalogSubGame.activities.length} lap options</p>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                            {activeCatalogSubGame.activities.map((activity) => {
                              const selected = selectedActivityIds.includes(activity.id);
                              const qty = selected ? Math.max(1, Math.floor(activityQty[activity.id] ?? 1)) : 0;
                              const price = getCatalogPrice(activity, activeBranchKey);
                              return (
                                <article
                                  key={activity.id}
                                  className={`rounded-2xl border p-3.5 transition md:p-4 ${
                                    selected ? "border-accent/50 bg-accent/10 shadow-sm" : "border-border bg-surface/95 hover:border-accent/30"
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <p className="text-sm font-semibold text-text">{activity.variantLabel ?? activity.name}</p>
                                      <p className="mt-1 text-[11px] text-muted">{activity.bookingName ?? `${activeCatalogGroup.title} • ${activeCatalogSubGame.title}`}</p>
                                    </div>
                                    <div className="text-right">
                                      <p className="text-sm font-semibold text-text">{formatCurrency(price)}</p>
                                      <p className="text-[11px] text-muted">{formatCatalogMetric(activity)}</p>
                                    </div>
                                  </div>

                                  <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface/70 px-3 py-2">
                                    <div>
                                      <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Quantity</p>
                                      <p className="text-sm font-semibold text-text">{qty}</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => decreaseActivityQty(activity.id, qty)}
                                        disabled={qty === 0}
                                        className="ui-btn ui-btn-neutral h-8 w-8 px-0 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        -
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => increaseActivityQty(activity.id, qty)}
                                        className="ui-btn ui-btn-info h-8 px-3 text-xs"
                                      >
                                        Add
                                      </button>
                                    </div>
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="mb-5 flex items-center justify-between gap-3">
                            <div>
                              <h4 className="text-lg font-semibold text-text">{activeCatalogGroup.title}</h4>
                              <p className="text-xs text-muted">{activeCatalogGroup.subGames.length} variants available</p>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                            {activeCatalogGroup.subGames.map((subGame) => {
                              const selectedCount = subGame.activities.filter((activity) => selectedActivityIds.includes(activity.id)).length;
                              const subGamePrices = subGame.activities.map((activity) => getCatalogPrice(activity, activeBranchKey)).filter((price) => price > 0);
                              const minPrice = subGamePrices.length ? Math.min(...subGamePrices) : 0;
                              return (
                                <button
                                  key={subGame.key}
                                  type="button"
                                  onClick={() => setActiveCatalogSubGameKey(subGame.key)}
                                  className="group rounded-2xl border border-border bg-panel/45 p-4 text-left shadow-sm transition hover:border-accent/35 hover:bg-panel/60 md:p-5"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <p className="text-sm font-semibold text-text">{subGame.title}</p>
                                      <p className="mt-1 text-xs text-muted">{subGame.activities.length} lap options</p>
                                    </div>
                                    {selectedCount > 0 ? (
                                      <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
                                        {selectedCount} selected
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="mt-4 flex items-center justify-between text-xs">
                                    <span className="text-muted">Starting price</span>
                                    <span className="font-semibold text-text">{formatCurrency(minPrice)}</span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  </section>
                ) : (
                  <div className="rounded-2xl border border-border bg-surface p-4 md:p-5">
                    <div className="grid justify-items-center gap-4 [grid-template-columns:repeat(auto-fit,minmax(84px,1fr))] sm:gap-5 xl:gap-6">
                      {groupedCatalogActivities.map((group) => (
                        <button
                          key={group.key}
                          type="button"
                          onClick={() => {
                            setActiveCatalogGameKey(group.key);
                            setActiveCatalogSubGameKey(null);
                          }}
                          className="group flex h-full flex-col items-center gap-2 rounded-2xl border border-transparent p-1.5 transition hover:border-accent/30 hover:bg-panel/30"
                        >
                          <div className="relative h-[76px] w-[76px] overflow-hidden rounded-2xl border border-border bg-panel shadow-sm transition group-hover:border-accent/40">
                            {group.imageUrl ? (
                              <img src={group.imageUrl} alt={group.title} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_top,#fde68a_0%,transparent_46%),linear-gradient(145deg,#0f172a,#1e293b)] text-[10px] font-semibold uppercase tracking-[0.18em] text-white/70">
                                {group.title.slice(0, 3)}
                              </div>
                            )}
                          </div>
                          <span className="w-[84px] text-center text-[11px] font-semibold leading-tight text-text">{group.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <aside className="rounded-2xl border border-border bg-panel p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.09em] text-muted">Booking Summary</p>
              <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-xl border border-border bg-surface px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Location</p>
                  <p className="mt-1 font-semibold text-text">
                    {ADMIN_LOCATIONS.find((location) => location.id === createLocation)?.name ?? createLocation}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Date</p>
                  <p className="mt-1 font-semibold text-text">{createDate}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Customer</p>
                  <p className="mt-1 font-semibold text-text">{customerName.trim() || "Pending name"}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface px-3 py-3">
                  <p className="text-[11px] uppercase tracking-[0.08em] text-muted">Mobile</p>
                  <p className="mt-1 font-semibold text-text">{normalizedCustomerPhone || "Pending phone"}</p>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-border bg-surface px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-text">Selected Activities</p>
                  <p className="text-xs text-muted">{selectedActivityIds.length} items</p>
                </div>
                {selectedActivities.length === 0 ? (
                  <p className="mt-3 text-sm text-muted">Choose activities from the left catalog to build the booking.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {selectedActivities.map((activity) => {
                      const qty = Math.max(1, Math.floor(activityQty[activity.id] ?? 1));
                      const price = getCatalogPrice(activity, activeBranchKey);
                      return (
                        <div key={activity.id} className="rounded-xl border border-border/70 bg-panel/40 px-3 py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-text">{activity.variantLabel ?? activity.name}</p>
                              <p className="text-xs text-muted">
                                {activity.bookingName ?? activity.name}
                              </p>
                              <div className="mt-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => decreaseActivityQty(activity.id, qty)}
                                  disabled={qty === 0}
                                  className="ui-btn ui-btn-neutral h-7 w-7 px-0 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  -
                                </button>
                                <span className="min-w-[28px] text-center text-sm font-semibold text-text">{qty}</span>
                                <button
                                  type="button"
                                  onClick={() => increaseActivityQty(activity.id, qty)}
                                  className="ui-btn ui-btn-info h-7 w-7 px-0 text-sm"
                                >
                                  +
                                </button>
                                <span className="text-xs text-muted">{formatCatalogMetric(activity)}</span>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setActivityQty((current) => ({ ...current, [activity.id]: 0 }));
                                  setSelectedActivityIds((current) => current.filter((id) => id !== activity.id));
                                }}
                                aria-label={`Remove ${activity.variantLabel ?? activity.name}`}
                                className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-xs font-semibold text-muted transition hover:border-accent/40 hover:text-accent"
                              >
                                ×
                              </button>
                              <p className="text-sm font-semibold text-text">{formatCurrency(price * qty)}</p>
                              <p className="text-[11px] text-muted">{formatCurrency(price)} each</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="mt-4 rounded-xl border border-border bg-surface px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.09em] text-muted">Discount</p>
                <select
                  value={discountPercent}
                  onChange={(event) => setDiscountPercent(Number(event.target.value) as 0 | 5 | 10 | 15)}
                  className="ui-field mt-2 min-h-10 w-full"
                >
                  <option value={0}>No Discount</option>
                  <option value={5}>5%</option>
                  <option value={10}>10%</option>
                  <option value={15}>15%</option>
                </select>
              </div>

              <div className="mt-4 rounded-2xl border border-accent/30 bg-accent/10 px-4 py-4">
                {discountPercent > 0 ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted">Subtotal</p>
                      <p className="text-sm text-muted line-through">{formatCurrency(totalAmount)}</p>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted">Discount ({discountPercent}%)</p>
                      <p className="text-sm text-success">-{formatCurrency(discountAmount)}</p>
                    </div>
                  </>
                ) : null}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-text">Total</p>
                  <p className="text-xl font-semibold text-accent">{formatCurrency(finalAmount)}</p>
                </div>
                <p className="mt-1 text-xs text-muted">Razorpay payment link will be generated for this exact amount.</p>
              </div>

              <button
                type="submit"
                disabled={sendingLink || !canSendBookingLinks || selectedActivityIds.length === 0}
                className="ui-btn ui-btn-primary mt-4 min-h-11 w-full text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sendingLink ? "Sending..." : "Send Payment Link"}
              </button>
            </aside>
          </div>
        </form>
      </div>

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-text">Manage Bookings</h3>
          <div className="flex flex-wrap gap-2">
            {role !== "telecaller" ? (
              <button type="button" onClick={() => void handleScanBoarding()} className="ui-btn ui-btn-warning min-h-9 px-3 py-1.5 text-xs">
                Scan Boarding
              </button>
            ) : null}
            <button type="button" onClick={() => void loadBookings()} className="ui-btn ui-btn-neutral min-h-9 px-3 py-1.5 text-xs">
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                const headers = ["Booking ID", "Customer", "Phone", "Amount", "Booking Status", "Payment Status"];
                const rows = filteredBookings.map((b) =>
                  [b.id, String(b.userDisplayName ?? "Unknown"), String(b.userPhone ?? b.userId), String(b.finalAmount), b.bookingStatus, b.paymentStatus]
                    .map((value) => `"${value.replace(/"/g, '""')}"`)
                    .join(",")
                );
                const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
                const link = document.createElement("a");
                link.href = URL.createObjectURL(blob);
                link.download = `bookings_export_${formatDateInput(new Date())}.csv`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
              }}
              className="ui-btn ui-btn-success min-h-9 px-3 py-1.5 text-xs"
            >
              Export CSV
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-5">
          <input type="text" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search..." className="ui-field min-h-10" />
          <input type="date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} className="ui-field min-h-10" />
          <select value={gameFilter} onChange={(event) => setGameFilter(event.target.value)} className="ui-field min-h-10">
            <option value="all">All Games</option>
            {uniqueGames.map((game) => (
              <option key={game} value={game}>{game}</option>
            ))}
          </select>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="ui-field min-h-10">
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select value={checkInFilter} onChange={(event) => setCheckInFilter(event.target.value)} className="ui-field min-h-10">
            <option value="all">All Check-In</option>
            <option value="pending">Pending</option>
            <option value="completed">Checked-In</option>
            <option value="boarded">Boarded</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setActiveLocation("all")} className={`ui-btn min-h-8 px-3 py-1 text-xs ${activeLocation === "all" ? "ui-btn-info" : "ui-btn-neutral"}`}>All</button>
          {ADMIN_LOCATIONS.map((location) => (
            <button
              key={location.id}
              type="button"
              onClick={() => setActiveLocation(location.id)}
              className={`ui-btn min-h-8 px-3 py-1 text-xs ${activeLocation === location.id ? "ui-btn-info" : "ui-btn-neutral"}`}
            >
              {location.name}
            </button>
          ))}
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-border/60">
          <table className="min-w-full divide-y divide-border/60 text-sm">
            <thead className="bg-surface/45 text-left text-xs uppercase tracking-[0.08em] text-muted">
              <tr>
                {canBulkDelete ? (
                  <th className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={filteredBookings.length > 0 && selectedBookings.size === filteredBookings.length}
                      onChange={() =>
                        setSelectedBookings(
                          selectedBookings.size === filteredBookings.length ? new Set() : new Set(filteredBookings.map((booking) => booking.id))
                        )
                      }
                    />
                  </th>
                ) : null}
                <th className="px-3 py-2"><button type="button" onClick={() => setSortConfig((c) => ({ key: "id", direction: c.key === "id" && c.direction === "asc" ? "desc" : "asc" }))}>Order</button></th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Games</th>
                <th className="px-3 py-2"><button type="button" onClick={() => setSortConfig((c) => ({ key: "scheduledDate", direction: c.key === "scheduledDate" && c.direction === "asc" ? "desc" : "asc" }))}>Date</button></th>
                <th className="px-3 py-2">Payment</th>
                <th className="px-3 py-2"><button type="button" onClick={() => setSortConfig((c) => ({ key: "amount", direction: c.key === "amount" && c.direction === "asc" ? "desc" : "asc" }))}>Amount</button></th>
                <th className="px-3 py-2"><button type="button" onClick={() => setSortConfig((c) => ({ key: "bookingStatus", direction: c.key === "bookingStatus" && c.direction === "asc" ? "desc" : "asc" }))}>Status</button></th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/55">
              {loading ? (
                <tr><td className="px-3 py-6 text-center text-muted" colSpan={canBulkDelete ? 9 : 8}>Loading bookings...</td></tr>
              ) : paged.length === 0 ? (
                <tr><td className="px-3 py-6 text-center text-muted" colSpan={canBulkDelete ? 9 : 8}>No bookings found.</td></tr>
              ) : (
                paged.map((booking) => (
                  <tr key={booking.id} className={selectedBookings.has(booking.id) ? "bg-accent/5" : "hover:bg-panel/40"}>
                    {canBulkDelete ? (
                      <td className="px-3 py-2 align-top">
                        <input
                          type="checkbox"
                          checked={selectedBookings.has(booking.id)}
                          onChange={() =>
                            setSelectedBookings((current) => {
                              const next = new Set(current);
                              if (next.has(booking.id)) next.delete(booking.id);
                              else next.add(booking.id);
                              return next;
                            })
                          }
                        />
                      </td>
                    ) : null}
                    <td className="px-3 py-2 align-top"><p className="font-mono text-xs font-semibold text-text">{booking.id}</p><p className="text-xs text-muted">{new Date(booking.createdAt).toLocaleString("en-IN")}</p></td>
                    <td className="px-3 py-2 align-top"><p className="font-medium text-text">{String(booking.userDisplayName ?? "Unknown")}</p><p className="text-xs text-muted">{String(booking.userPhone ?? booking.userId)}</p></td>
                    <td className="px-3 py-2 align-top text-xs text-muted">{(booking.items || []).map((item, index) => `${index + 1}. ${String(item.activity?.name ?? "Activity")} x${item.quantity}`).join(" | ")}</td>
                    <td className="px-3 py-2 align-top"><p className="text-sm text-text">{new Date(booking.sessionDate).toLocaleDateString("en-IN")}</p><p className="text-xs text-muted">{booking.locationId}</p></td>
                    <td className="px-3 py-2 align-top"><p className="text-sm text-text">{booking.paymentMethod || "Unknown"}</p><p className="text-xs text-muted">Payment: {booking.paymentStatus}</p>{booking.paymentMethod === "link" ? <p className="text-xs text-muted">Link: {String(booking.paymentLinkStatus ?? "sent")}</p> : null}{booking.razorpayOrderId ? <p className="text-[11px] font-mono text-muted">OID: {booking.razorpayOrderId}</p> : null}{booking.paymentId && !["wallet", "free", "unknown"].includes(booking.paymentId) ? <p className="text-[11px] font-mono text-muted">PID: {booking.paymentId}</p> : null}</td>
                    <td className="px-3 py-2 align-top text-sm font-semibold text-text">{formatCurrency(booking.finalAmount)}</td>
                    <td className="px-3 py-2 align-top"><p className="text-sm capitalize text-text">{booking.bookingStatus}</p><p className="text-xs capitalize text-muted">{booking.checkInStatus || "pending"}</p></td>
                    <td className="px-3 py-2 align-top text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => void applyUpdate(booking, { bookingStatus: "completed", checkInStatus: "boarded" }, `Claimed ${booking.id}.`)} className="ui-btn ui-btn-success min-h-8 px-2 py-1 text-[11px]">Claim</button>
                        {isHelicopter(booking) && (booking.bookingStatus === "confirmed" || booking.bookingStatus === "completed") ? (
                          <>
                            <button type="button" onClick={() => void applyUpdate(booking, { checkInStatus: "completed" }, `Checked-in ${booking.id}.`)} className="ui-btn ui-btn-info min-h-8 px-2 py-1 text-[11px]">Check-In</button>
                            <button type="button" onClick={() => window.open(`${ASQUARE_WEB_BASE_URL}/check-in/${booking.id}`, "_blank")} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-[11px]">Web</button>
                          </>
                        ) : null}
                        {canManageAdvanced && (booking.bookingStatus === "confirmed" || booking.bookingStatus === "completed") ? (
                          <>
                            <button type="button" onClick={() => void asquareBookingsApi.triggerInteraktBookingConfirmation(booking.id)} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-[11px]">Resend</button>
                            <button type="button" onClick={() => window.open(`${ASQUARE_WEB_BASE_URL}/boarding-pass/${booking.id}`, "_blank")} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-[11px]">Ticket</button>
                          </>
                        ) : null}
                        {canManageAdvanced ? <button type="button" onClick={() => void handleEditReschedule(booking)} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-[11px]">Reschedule</button> : null}
                        {canDelete ? (
                          <>
                            <button type="button" onClick={() => void handleEditQuantity(booking)} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-[11px]">Quantity</button>
                            <button type="button" onClick={() => void handleEditAll(booking)} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-[11px]">Edit All</button>
                            <button type="button" onClick={() => void applyUpdate(booking, { bookingStatus: "cancelled", paymentStatus: booking.paymentStatus === "pending" ? "failed" : booking.paymentStatus }, `Cancelled ${booking.id}.`)} className="ui-btn ui-btn-warning min-h-8 px-2 py-1 text-[11px]">Cancel</button>
                            <button type="button" onClick={async () => { if (!window.confirm(`Delete ${booking.id}?`)) return; const ok = await asquareBookingsApi.deleteBooking(booking.id, booking.userId, actor); if (ok) setBookings((current) => current.filter((entry) => entry.id !== booking.id)); }} className="ui-btn ui-btn-critical min-h-8 px-2 py-1 text-[11px]">Delete</button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted">Page {page} / {totalPages} � {filteredBookings.length} bookings</p>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setCurrentPage((current) => Math.max(1, current - 1))} className="ui-btn ui-btn-neutral min-h-8 px-3 py-1 text-xs disabled:opacity-50">Prev</button>
            <button type="button" disabled={page >= totalPages} onClick={() => setCurrentPage((current) => Math.min(totalPages, current + 1))} className="ui-btn ui-btn-neutral min-h-8 px-3 py-1 text-xs disabled:opacity-50">Next</button>
          </div>
        </div>
      </div>

      {selectedBookings.size > 0 && canBulkDelete ? (
        <div className="fixed bottom-4 left-1/2 z-40 flex w-[95%] -translate-x-1/2 items-center justify-between rounded-xl border border-border bg-surface px-4 py-3 shadow-xl md:w-auto md:gap-4">
          <p className="text-xs text-text">{selectedBookings.size} selected</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setSelectedBookings(new Set())} className="ui-btn ui-btn-neutral min-h-8 px-3 py-1 text-xs">Deselect</button>
            <button type="button" onClick={() => void handleBulkDelete()} className="ui-btn ui-btn-critical min-h-8 px-3 py-1 text-xs">Delete Selection</button>
          </div>
        </div>
      ) : null}
    </ModulePageLayout>
  );
};

export default BookingsModule;
