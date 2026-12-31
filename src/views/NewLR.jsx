"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CarFront, ChevronRight, CircleCheck, Hash, Info, Plus, Route } from "lucide-react";
import { useRouter } from "next/navigation";
import { api, swr } from "../lib/api";
import { useAuth } from "../lib/AuthContext";
import OfficeHeader from "../components/OfficeHeader";
import ClientCombobox from "../components/ClientCombobox";
import Select from "../components/Select";
import SolidIcon from "../components/SolidIcon";
import ScanLR from "../components/ScanLR";
import { DriverCard, driverBody, driverProblem, driverToSend, ownDriver } from "../components/DriverPick";
import { CheckTag, Field, SmallPlaces, Step } from "../components/LRForm";
import useCard from "../components/useCard";
import { LrDate, createLr, daysAway, niceDate } from "../components/LrDate";
import ReturnableLR from "./ReturnableLR";
import { tripNote, truckFree, no12Props, is12, goodsProblem } from "../lib/lrFields";
import { LR_CATEGORIES, OTHER_KINDS, lrType, typeInfo } from "../components/LRCategory";
import { cardNames, matchRoute, norm, onCard, routeLabel, routesFor, axleOf, axleLabel } from "../lib/billing";
import { tripMoney, tripRates, sumWeightKg, rupees, UNIT_LABEL, tripLabel } from "../lib/transporters";

// Form keys the photo scan can fill, and their labels for the "check these" summary.
const SCANNABLE = {
  consignorName: "Consignor",
  consignorAddress: "Consignor address",
  consigneeName: "Consignee",
  consigneeAddress: "Consignee address",
  fromLocation: "From",
  toLocation: "To",
  ewayBillNo: "E-way bill no.",
  invoiceNo: "Invoice no.",
  refNo: "PO no.",
  invoiceDate: "Invoice date",
  sealNo: "Seal no.",
  packing: "Packing",
  consignorGstin: "Consignor GST",
  consigneeGstin: "Consignee GST",
  freightTerms: "Freight terms",
  remarks: "Remarks",
};
// Goods lines on computers: [field, heading, min width]. One line per material / tax invoice.
const ITEM_COLS = [
  ["noOfPkgs", "Qty", 60],
  ["saidToContain", "Said to Contain", 150],
  ["invoiceNo", "Invoice No.", 110],
  ["invoiceValue", "Trans. Value (₹)", 110],
  ["weightKg", "Weight (Kg)", 80],
  ["ratePerKg", "Rate/Kg", 70],
  ["freightAmount", "Freight (₹)", 90],
  ["remarks", "Remarks", 110],
];
// Line trips are for SXL or MXL trucks only (axle); other trips for any truck.
const fits = (r, truck) => !r.axle || (truck && axleOf(truck.vehicle_type) === r.axle);
const BOOK_TYPES = ["local", "line", "returnable"]; // LRs our own booked truck can make
const typeOf = (f) => lrType(f.category, f.category === "transporter" ? f.transporterKind : f.otherKind);
const plate = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const emptyItem = () => ({
  noOfPkgs: "",
  saidToContain: "",
  weightKg: "",
  ratePerKg: "",
  freightAmount: "",
  remarks: "",
  invoiceNo: "",
  invoiceValue: "",
});
const isBlankItem = (i) => !Object.entries(i).some(([k, v]) => k !== "_photo" && String(v).trim()); // _photo = the scanned photo that added it
const noName = (i) => !isBlankItem(i) && !i.saidToContain.trim(); // its red box: the goods name is printed on the LR
const firstWord = (n) => String(n || "").trim().toLowerCase().split(/\s+/)[0];
const toNum = (v) => Number(String(v ?? "").replace(/,/g, "")) || 0;


export default function NewLR() {
  const router = useRouter();
  const { user } = useAuth();
  const isOfficeUser = user?.role === "owner" || user?.role === "dispatcher";
  // A transporter's own login: only transporter LRs, only its own trucks.
  const isTransporterUser = user?.role === "transporter";
  // LR Creator and transporters don't choose freight terms; the LR gets the default ("To Pay").
  const showFreightTerms = isOfficeUser;
  const [vehicles, setVehicles] = useState([]);
  const [clients, setClients] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    category: isTransporterUser ? "transporter" : "", // "local" | "line" | "transporter" — chosen first
    transporterKind: "", // transporter LRs: "local" or "line" (Local / Line Transporter)
    transporterId: "", // transporter LRs: the company, then its truck (vehicleId) and trip
    transporterRateId: "",
    lrDate: "", // "" = today, put by the server; only a tap on Change fills it, never a photo
    consignorName: "",
    consignorAddress: "",
    consigneeName: "",
    consigneeAddress: "",
    vehicleId: "",
    fromLocation: "",
    toLocation: "",
    fromPlace: "", // the real places, printed small: From / To are the rate card's names
    toPlace: "",
    invoiceNo: "",
    invoiceTax: "",
    invoiceTotal: "", // "" = automatic (value + taxes)
    ewayBillNo: "",
    refNo: "",
    invoiceDate: "",
    sealNo: "",
    packing: "",
    consignorGstin: "",
    consigneeGstin: "",
    freightTerms: "To Pay",
    otherKind: "", // "Other" LRs: "local" or "line"
    otherCompany: "", // "Other" LR: the outside truck, typed by hand
    otherVehicleNo: "",
    otherDriverName: "",
    otherDriverPhone: "",
    remarks: "",
    status: "Draft",
  });
  // Boxes the person filled by hand: a photo never changes them. formRef = the newest form (photos are read in the background).
  const hand = useRef(new Set());
  const byHand = (...keys) => keys.forEach((k) => hand.current.add(k));
  const formRef = useRef(form);
  formRef.current = form;
  const [items, setItems] = useState([emptyItem()]);
  // Fields filled from a scanned photo: highlighted until the person edits them.
  const [aiFilled, setAiFilled] = useState(() => new Set());
  const [scanNote, setScanNote] = useState(null);
  const [badDate, setBadDate] = useState(""); // an invoice date the photo reader got far from today: not used, must be typed

  // Truck Booking: open bookings. The LR of a booked truck takes the booked LR no. and driver.
  const [bookings, setBookings] = useState([]);
  const wanted = useRef(null);
  const [skipBooking, setSkipBooking] = useState(null); // booking id the person said "don't use"
  useEffect(() => {
    swr(() => api.vehicles.list(), setVehicles).catch((err) => setError(err.message));
    swr(() => api.clients.list(), setClients).catch((err) => setError(err.message));
    // Opened by "Scan invoice" in Truck Booking (?booking=id): that booking's truck, driver and LR no. come by themselves.
    const want = Number(new URLSearchParams(window.location.search).get("booking"));
    const gotBookings = (list) => {
      setBookings(list);
      const b = want && !wanted.current && list.find((x) => x.id === want);
      if (b) pickBooking((wanted.current = b));
    };
    if (!isTransporterUser) {
      swr(() => api.bookings.open(), gotBookings)
        .then((list) => {
          if (!want || list.some((x) => x.id === want)) return;
          setForm((f) => ({ ...f, category: "", vehicleId: "" })); // the saved list was old
          setError("This booking already has its LR, or it was cancelled. See Truck Booking.");
        })
        .catch(() => {});
    }
    if (!isTransporterUser) swr(() => api.lrs.crew(), setCrew).catch(() => {});
    if (!isTransporterUser) swr(() => api.lrs.others(), setOthers).catch(() => {});
    swr(() => api.lrs.extras(), setExtras).catch(() => {});
  }, [isTransporterUser]);
  const booking = form.category !== "transporter" && bookings.find((b) => String(b.vehicle_id) === form.vehicleId && b.id !== skipBooking);
  // Driver: the truck's own comes by itself; another one can be picked or typed. driver = null until it is changed by hand.
  const [crew, setCrew] = useState(null);
  const [others, setOthers] = useState({ companies: [], trucks: [] }); // "Other" LR suggestions
  const [extras, setExtras] = useState({ packing: false, seal: false, webcam: false, client: null, from: "" }); // Office's choices in Settings
  const [driver, setDriver] = useState(null);
  const [showRemarks, setShowRemarks] = useState(false); // Remarks box opens on tap
  useEffect(() => setDriver(null), [form.vehicleId]);
  const crewTruck = form.category !== "transporter" && !booking && crew?.trucks.find((t) => String(t.id) === form.vehicleId);
  const own = crewTruck ? ownDriver(crewTruck, crew.drivers) : null;
  // A booking picked from the list: its truck and LR type.
  function pickBooking(b) {
    setForm((f) => ({ ...f, category: b.category, transporterKind: "", otherKind: "", transporterId: "", transporterRateId: "", vehicleId: String(b.vehicle_id) }));
    byHand("vehicleId");
    setSkipBooking(null);
  }

  // The company Office chose as default (Settings) is filled in with its address, GST and usual From.
  // Another company (typed, picked or scanned) must not keep any of them.
  const home = !isTransporterUser && clients.find((c) => c.id === extras.client);
  const autoFrom = useRef(false); // From was filled by this default, not by a person, a trip or a photo
  useEffect(() => {
    if (!home) return;
    const f = formRef.current;
    const blank = !f.consignorName.trim();
    const patch = {};
    if (blank ? !hand.current.has("consignorName") : firstWord(f.consignorName) === firstWord(home.name)) {
      if (blank) patch.consignorName = home.name;
      if (!f.consignorAddress.trim()) patch.consignorAddress = home.address || "";
      if (!f.consignorGstin.trim()) patch.consignorGstin = home.gstin || "";
      if (!f.fromLocation.trim() && extras.from && !hand.current.has("fromLocation")) {
        patch.fromLocation = extras.from;
        autoFrom.current = true;
      }
    } else {
      if (home.address && f.consignorAddress === home.address) patch.consignorAddress = "";
      if (home.gstin && f.consignorGstin === home.gstin) patch.consignorGstin = "";
      if (autoFrom.current && f.fromLocation === extras.from) patch.fromLocation = "";
      autoFrom.current = false;
    }
    if (Object.keys(patch).length) setForm((cur) => ({ ...cur, ...patch }));
  }, [form.consignorName, home, extras.from]);

  // Rate-card routes of the consignor's client (e.g. Kalyani). The LR saves the chosen route so
  // Billing charges exactly that rate. how: "auto" = suggested from From/To + truck,
  // "picked" = chosen from the list, "off" = "Not on rate card".
  // Local LRs (also Local Other and Local Transporter) list only the client's Local routes, and the route fills From / To.
  const [photos, setPhotos] = useState([]); // scanned photos, saved with the LR
  const [saved, setSaved] = useState({ routes: [], client: "" });
  const setRateRoutes = (routes, client = "") => setSaved({ routes, client });
  const isLocal = (form.category === "transporter" ? form.transporterKind : form.category === "other" ? form.otherKind : form.category) === "local";
  const rateRoutes = useMemo(() => routesFor(saved.routes, isLocal, saved.client), [saved, isLocal]);
  const [typing, setTyping] = useState(false); // the cursor is in From or To: the route waits until it leaves
  const [route, setRoute] = useState({ id: "", how: "auto" });

  // Transporters (company, owner, trucks, trips) — loaded when a transporter LR is being made.
  const [transporters, setTransporters] = useState(null);
  useEffect(() => {
    if (form.category !== "transporter" || transporters) return;
    api.transporters
      .list()
      .then((list) => {
        setTransporters(list);
        // A transporter's login: its own company is already picked.
        if (isTransporterUser && list[0]) setForm((f) => ({ ...f, ...transporterPatch(list[0]) }));
      })
      .catch((err) => setError(err.message));
  }, [form.category, transporters, isTransporterUser]);
  const transporter = transporters?.find((t) => String(t.id) === form.transporterId);
  const trip = transporter?.rates.find((r) => String(r.id) === form.transporterRateId);

  useEffect(() => {
    const name = form.consignorName.trim();
    if (!name || isTransporterUser) return setRateRoutes([]);
    let stale = false; // a slow answer for the company before must not replace this one's routes
    const show = (list, client) => !stale && setRateRoutes(list, client);
    const t = setTimeout(() => {
      api.lrs.routes(name).then((d) => show(d.routes, d.client)).catch(() => show([]));
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [form.consignorName, isTransporterUser]);

  const truck = [...vehicles, ...(transporter?.vehicles || [])].find((v) => String(v.id) === form.vehicleId);
  const truckNo = form.category === "other" ? form.otherVehicleNo.trim().toUpperCase() : truck?.vehicle_no;
  const vehicleType = vehicles.find((v) => String(v.id) === form.vehicleId)?.vehicle_type;

  useEffect(() => {
    setRoute((cur) => {
      if (cur.how === "off") return cur;
      const axle = axleOf(vehicleType);
      const r = cur.how === "picked" && rateRoutes.find((x) => x.id === cur.id);
      if (r) {
        // Picked by hand: it stays, only moved to the same trip at the truck's axle rate (Kia / Chennai: Multi vs Single Axle).
        const sib = axle && r.axle && r.axle !== axle &&
          rateRoutes.find((x) => x.from_location === r.from_location && x.to_location === r.to_location && x.axle === axle);
        return sib ? { id: sib.id, how: "picked" } : cur;
      }
      const m = matchRoute({ from_location: form.fromLocation, to_location: form.toLocation, vehicle_type: vehicleType }, rateRoutes);
      const id = m ? m.id : "";
      return cur.how === "auto" && cur.id === id ? cur : { id, how: "auto" };
    });
  }, [form.fromLocation, form.toLocation, vehicleType, rateRoutes]);

  // From / To are the route's own names (every LR type); the real places move to the small place boxes.
  const cardRoute = rateRoutes.find((x) => x.id === route.id) || null;
  const card = useCard({ form, setForm, hand, r: cardRoute, typing });
  const onRoute = Boolean(cardRoute);

  function pickRoute(value) {
    if (value === "none") return setRoute({ id: "", how: "off" });
    setRoute({ id: Number(value), how: "picked" });
    ["fromLocation", "toLocation"].forEach(clearAi);
    byHand("fromLocation", "toLocation"); // a photo doesn't change them: its places go to the small boxes
  }

  const availableVehicles = useMemo(
    () =>
      vehicles.filter(
        (v) => String(v.id) === form.vehicleId || (v.category === form.category && (v.category === "line" || truckFree(v))) // Line: every truck, busy ones say so
      ),
    [vehicles, form.vehicleId, form.category]
  );

  // Transactional value = sum of the goods lines; total = value + taxes unless typed over.
  const invoiceValue = useMemo(() => items.reduce((s, i) => s + toNum(i.invoiceValue), 0), [items]);
  const autoTotal = Math.round((invoiceValue + toNum(form.invoiceTax)) * 100) / 100;
  const invoiceTotal = form.invoiceTotal !== "" ? form.invoiceTotal : invoiceValue || form.invoiceTax ? String(autoTotal) : "";

  const totalAmount = useMemo(
    () => items.reduce((sum, item) => sum + (parseFloat(item.freightAmount) || 0), 0),
    [items]
  );

  function clearAi(key) {
    setAiFilled((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }

  // Switching the LR type drops a vehicle (and transporter / trip) from another type.
  // type = local | line | transporter-local | transporter-line | returnable | other-local | other-line | other-returnable | other-transporter.
  function setCategory(type) {
    let [category, kind = ""] = type.split("-");
    // Returnable Other / Returnable Other Line Transporter: the Returnable form with a typed truck.
    if (type === "other-returnable" || type === "other-transporter") category = "returnable";
    const transporterKind = category === "transporter" ? kind : "";
    const otherKind = category === "transporter" ? "" : kind;
    // The hired trip goes with its type: From / To are the real places again.
    const old = type !== typeOf(form) && (card.current?.under || card.current);
    const back = old?.trip ? { fromLocation: form.fromPlace || old.was.fromLocation, toLocation: form.toPlace || old.was.toLocation, fromPlace: "", toPlace: "" } : {};
    if (old?.trip) {
      card.current = null;
      ["fromLocation", "toLocation"].forEach((k) => hand.current.delete(k));
    }
    setForm((f) => {
      if (typeOf(f) === type) return f;
      const v = vehicles.find((x) => String(x.id) === f.vehicleId);
      // A booked truck stays for every type our own trucks can do ("" = back at the type list).
      const keep = booking ? ["", ...BOOK_TYPES].includes(category) && !kind : category !== "transporter" && f.category !== "transporter" && !(v && v.category !== category);
      return { ...f, ...back, category, transporterKind, otherKind, vehicleId: keep ? f.vehicleId : "", transporterId: "", transporterRateId: "" };
    });
  }
  const type = typeOf(form);
  // Another LR type for the booked truck: its routes are other ones, so the route is found again.
  function pickBookType(t) {
    byHand("vehicleId"); // a next photo must not switch the type back
    if (t === type) return;
    setRoute({ id: "", how: "auto" });
    setCategory(t);
  }
  // Without the booking the truck makes only LRs of its own type again.
  function dropBooking() {
    setSkipBooking(booking.id);
    if (form.category !== "returnable") pickBookType(booking.category);
  }
  // Transporters of the chosen kind (Local or Line).
  const ofKind = (transporters || []).filter((t) => t.kind === (form.transporterKind || "local"));

  // Picking a trip fills From / To, and the consignor when the trip is billed to a client (Line trips).
  // f = the boxes as they are now (a photo's places included): the real places stay as the small place names.
  function tripPatch(r, f = formRef.current) {
    if (!r) return { transporterRateId: "" };
    const places = onCard(f, r, card.current);
    card.current = { ...cardNames(r), trip: true, was: { fromLocation: f.fromLocation, toLocation: f.toLocation } };
    const c = r.client_name && clients.find((x) => x.name === r.client_name);
    return {
      transporterRateId: String(r.id),
      ...places,
      ...(c ? { consignorName: c.name, consignorAddress: c.address || "", consignorGstin: c.gstin || "" } : {}),
    };
  }
  // Picking a transporter: its only truck / only trip (that fits the truck) is picked too.
  function transporterPatch(t) {
    const truck = t.vehicles.length === 1 ? t.vehicles[0] : null;
    const ok = truck || !t.rates.some((r) => r.axle) ? t.rates.filter((r) => fits(r, truck)) : [];
    return {
      transporterId: String(t.id),
      vehicleId: truck ? String(truck.id) : "",
      ...(ok.length === 1 ? tripPatch(ok[0]) : { transporterRateId: "" }),
    };
  }
  // Changing the truck drops a trip meant for the other truck size.
  function pickTruck(id) {
    const v = transporter.vehicles.find((x) => String(x.id) === id);
    setForm((f) => ({ ...f, vehicleId: id, ...(trip && !fits(trip, v) ? { transporterRateId: "" } : {}) }));
    clearAi("vehicleId");
    byHand("vehicleId");
  }
  function pickTransporter(id) {
    const t = transporters.find((x) => String(x.id) === id);
    setForm((f) => ({ ...f, ...transporterPatch(t) }));
    setRoute({ id: "", how: "auto" });
    ["vehicleId", "fromLocation", "toLocation"].forEach(clearAi);
    byHand("vehicleId", "fromLocation", "toLocation");
  }
  function pickTrip(id) {
    setForm((f) => ({ ...f, ...tripPatch(transporter.rates.find((r) => String(r.id) === id)) }));
    setRoute({ id: "", how: "auto" }); // the new trip's From / To find the route
    clearAi("fromLocation");
    clearAi("toLocation");
    byHand("fromLocation", "toLocation");
  }
  // What the trip pays, shown by role: Office everything, a transporter its own rate, LR Creator none.
  const rateHint = (r) => {
    const slab = r.slab_kg != null ? ` (up to ${r.slab_kg / 1000} t; above: ₹${r.pay_rate_above})` : "";
    if (isOfficeUser) {
      const c = tripRates(r, 0).clientRate;
      return `Client ${c == null ? "rate missing" : `₹${c}`} · Transporter ${r.pay_rate > 0 ? `₹${r.pay_rate} ${UNIT_LABEL[r.unit]}` : "rate missing"}${slab}`;
    }
    return r.pay_rate > 0
        ? `₹${r.pay_rate} ${UNIT_LABEL[r.unit]}${slab}`
        : `Paid ${UNIT_LABEL[r.unit]}`;
  };

  // "Other" LR: a truck used before brings its company and last driver (only into empty boxes).
  function pickOtherTruck(value) {
    updateField("otherVehicleNo", value);
    const t = others.trucks.find((x) => plate(x.vehicle_no) === plate(value));
    if (!t) return;
    setForm((f) => ({
      ...f,
      otherCompany: f.otherCompany.trim() ? f.otherCompany : t.company || "",
      otherDriverName: f.otherDriverName.trim() ? f.otherDriverName : t.driver_name || "",
      otherDriverPhone: f.otherDriverPhone.trim() ? f.otherDriverPhone : t.driver_phone || "",
    }));
    byHand("otherCompany", "otherDriverName", "otherDriverPhone");
  }

  function updateField(field, value) {
    if (field === "fromLocation") autoFrom.current = false;
    setForm((f) => ({ ...f, [field]: value }));
    clearAi(field);
    byHand(field);
  }

  // photoIndex 0 = first photo: it may overwrite the form. Later photos (more tax invoices for the
  // same truck) only fill empty boxes, add their invoice / e-way bill numbers, goods lines and taxes.
  function applyScan({ legible, fields, items: scannedItems, unclearFields }, photoIndex = 0, photoId = null) {
    const first = photoIndex === 0;
    const form = formRef.current;
    const kept = (k) => hand.current.has(k) && !(k === "fromLocation" && autoFrom.current && form.fromLocation === extras.from) && Boolean(String(form[k] ?? "").trim());
    const filled = new Set();
    const patch = {};
    for (const key of Object.keys(SCANNABLE)) {
      if (key === "freightTerms" && !showFreightTerms) continue;
      if (fields[key]) {
        patch[key] = fields[key];
        filled.add(key);
      }
    }

    // Use the saved client when the scanned consignor matches one.
    const client = fields.consignorName
      ? clients.find((c) => c.name.toLowerCase() === fields.consignorName.toLowerCase())
      : null;
    if (client) {
      patch.consignorName = client.name;
      if (!fields.consignorGstin && client.gstin) patch.consignorGstin = client.gstin;
      if (!fields.consignorAddress && client.address) {
        patch.consignorAddress = client.address;
        filled.add("consignorAddress");
      }
    }

    // Pick the vehicle when the scanned number matches one in the list.
    let vehicleNote = "";
    if (fields.vehicleNo && form.category === "other") {
      if (kept("otherVehicleNo") && plate(form.otherVehicleNo) !== plate(fields.vehicleNo)) vehicleNote = `Please check: the paper shows truck ${fields.vehicleNo}, but you typed ${form.otherVehicleNo}.`;
      patch.otherVehicleNo = fields.vehicleNo.toUpperCase();
      filled.add("otherVehicleNo");
    } else if (fields.vehicleNo && kept("vehicleId")) {
      // The truck was picked by hand: keep it, but say so when the paper shows another one.
      const picked = [...vehicles, ...ofKind.flatMap((t) => t.vehicles)].find((v) => String(v.id) === form.vehicleId)?.vehicle_no;
      if (picked && plate(picked) !== plate(fields.vehicleNo)) vehicleNote = `Please check: the paper shows truck ${fields.vehicleNo}, but you picked ${picked}.`;
    } else if (fields.vehicleNo && form.category === "transporter") {
      const t = ofKind.find((x) => x.vehicles.some((v) => plate(v.vehicle_no) === plate(fields.vehicleNo)));
      if (t) {
        const v = t.vehicles.find((x) => plate(x.vehicle_no) === plate(fields.vehicleNo));
        Object.assign(patch, { transporterId: String(t.id), vehicleId: String(v.id) });
        const ok = t.rates.filter((r) => fits(r, v));
        const cur = t.rates.find((r) => String(r.id) === form.transporterRateId);
        if (form.transporterId !== String(t.id) || (cur && !fits(cur, v))) Object.assign(patch, ok.length === 1 ? tripPatch(ok[0], { ...form, ...patch }) : { transporterRateId: "" });
        filled.add("vehicleId");
      } else {
        vehicleNote = `Vehicle "${fields.vehicleNo}" isn't one of ${isTransporterUser ? "your" : `the ${form.transporterKind === "line" ? "Line" : "Local"} transporters'`} trucks — pick it by hand.`;
      }
    } else if (fields.vehicleNo) {
      const v = vehicles.find((x) => plate(x.vehicle_no) === plate(fields.vehicleNo));
      const booked = v && bookings.find((b) => b.vehicle_id === v.id);
      if (v && (booked || (truckFree(v) && v.category === form.category))) {
        // A booked truck brings its LR type along (the e-way bill's truck finds the booking).
        if (booked) patch.category = v.category;
        patch.vehicleId = String(v.id);
        filled.add("vehicleId");
      } else {
        vehicleNote = v
          ? v.category !== form.category
            ? `Vehicle ${v.vehicle_no} is a ${v.category === "local" ? "Local" : "Line"} vehicle, so it wasn't selected. Tap Back at the top and pick ${v.category === "local" ? "Local" : "Line"} to use it.`
            : `Vehicle ${v.vehicle_no} is ${v.status.toLowerCase()} right now, so it wasn't selected.`
          : `Vehicle "${fields.vehicleNo}" isn't in your vehicle list — pick it by hand or add it in Vehicles & Clients.`;
      }
    }

    // Same for the company: another company's address and GST must not come with it.
    if (kept("consignorName") && fields.consignorName && firstWord(fields.consignorName) !== firstWord(form.consignorName)) {
      vehicleNote = [vehicleNote, `Please check: the paper shows company ${fields.consignorName}, but you picked ${form.consignorName}.`].filter(Boolean).join(" ");
      ["consignorAddress", "consignorGstin"].forEach((k) => (delete patch[k], filled.delete(k)));
    }
    // The rate card's (or the trip's) names stay in From / To: the paper's places go to the small boxes.
    if (card.current && !patch.transporterRateId) {
      for (const [k, small] of [["fromLocation", "fromPlace"], ["toLocation", "toPlace"]]) {
        if (fields[k] && kept(k) && !hand.current.has(small) && norm(fields[k]) !== norm(form[k])) patch[small] = fields[k], filled.add(small);
      }
    }
    if (patch.transporterRateId) ["fromLocation", "toLocation"].forEach((k) => hand.current.delete(k)); // a new trip brings its own From / To
    for (const k of Object.keys(patch)) {
      if (kept(k)) delete patch[k], filled.delete(k);
      else hand.current.delete(k);
    }

    // A blurry photo can give the wrong year: such an invoice date is left for the person to type.
    if (patch.invoiceDate && daysAway(patch.invoiceDate) > 30) {
      setBadDate(patch.invoiceDate);
      delete patch.invoiceDate, filled.delete("invoiceDate");
    }
    if (patch.fromLocation) autoFrom.current = false;
    if (fields.taxAmount) filled.add("invoiceTax");
    // Updater form: photos are read one after another, each must see the form the last one left.
    setForm((f) => {
      const next = { ...f };
      for (const [k, v] of Object.entries(patch)) {
        if ((k === "invoiceNo" || k === "ewayBillNo") && !first && String(f[k] || "").trim()) {
          const have = f[k].split(",").map((x) => x.trim());
          if (!have.includes(String(v).trim())) next[k] = [...have, String(v).trim()].join(", ");
        } else if (first || !String(f[k] || "").trim()) next[k] = v;
      }
      if (fields.taxAmount) {
        next.invoiceTax = first ? fields.taxAmount : String(Math.round((toNum(f.invoiceTax) + toNum(fields.taxAmount)) * 100) / 100);
      }
      return next;
    });
    if (scannedItems.length) {
      // Drop empty rows, keep what's there, add this photo's lines below.
      setItems((rows) => [...rows.filter((r) => !isBlankItem(r)), ...scannedItems.map((i) => ({ ...emptyItem(), ...i, _photo: photoId }))]);
      filled.add("items");
    }
    setAiFilled((prev) => (first ? filled : new Set([...prev, ...filled])));
    setScanNote({ count: filled.size, legible, unclearFields, vehicleNote, photo: photoIndex + 1 });
  }

  function updateItem(index, field, value) {
    setItems((rows) => rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
    clearAi("items");
  }

  function applyClient(client) {
    setForm((f) => ({ ...f, consignorName: client.name, consignorAddress: client.address || "", consignorGstin: client.gstin || f.consignorGstin }));
    clearAi("consignorName");
    clearAi("consignorAddress");
    byHand("consignorName", ...(client.address ? ["consignorAddress"] : []), ...(client.gstin ? ["consignorGstin"] : []));
  }

  // Continue: shows the first empty must-fill box of this step, else goes on to the next step.
  function nextStep(e) {
    const step = e.currentTarget.closest("section");
    const empty = [...step.querySelectorAll("input[required]")].find((i) => !i.checkValidity());
    if (empty) return empty.reportValidity();
    step.nextElementSibling.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (!form.consignorName || !form.consigneeName || !form.fromLocation || !form.toLocation) {
      setError("Consignor, consignee, from, and to are required.");
      return;
    }
    if (form.category === "transporter") {
      if (!form.vehicleId || !trip) return setError("Pick the transporter, its truck and the trip.");
      if (!fits(trip, transporter.vehicles.find((v) => String(v.id) === form.vehicleId))) {
        return setError(`${trip.place} is for ${trip.axle === "multi" ? "MXL" : "SXL"} trucks — pick the trip again.`);
      }
      if (tripRates(trip, 0).needsWeight && !(sumWeightKg(items) > 0)) {
        return setError(`${trip.place} is paid by weight — fill the Weight (Kg) in the goods lines.`);
      }
    }
    if (form.category === "other") {
      if (!form.otherCompany.trim() || !form.otherVehicleNo.trim()) return setError("Type the truck owner's company and the truck number.");
      if (!form.otherDriverName.trim() || form.otherDriverPhone.replace(/\D/g, "").length < 10) return setError("Type the driver's name and 10-digit mobile number.");
    }
    const sendDriver = driverToSend(crewTruck, crew?.drivers, driver);
    const noGoods = goodsProblem(items.filter((i) => !isBlankItem(i)));
    if (noGoods) {
      // Phone cards and the desktop table are both on the page: go to the one that shows.
      [...document.querySelectorAll("[data-goods]")].find((x) => x.offsetParent && !x.value.trim())?.focus();
      return setError(noGoods);
    }
    if (sendDriver && driverProblem(sendDriver)) return setError(driverProblem(sendDriver));
    setSaving(true);
    try {
      const { freightTerms, otherDriverName, otherDriverPhone, ...rest } = form;
      const lr = await createLr({
        ...rest,
        ...(showFreightTerms ? { freightTerms } : {}),
        vehicleId: form.vehicleId ? Number(form.vehicleId) : null,
        routeId: route.id || null,
        amount: totalAmount,
        invoiceTotal,
        items: items.filter((i) => !isBlankItem(i)),
        bookingId: booking ? booking.id : null,
        photos: photos.map((p) => p.src),
        ...(sendDriver ? driverBody(sendDriver) : {}),
        ...(form.category === "other" ? { driverName: otherDriverName, driverPhone: otherDriverPhone } : {}),
      });
      router.push(`/lrs/${lr.id}/invoice`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col">
      <OfficeHeader />
      <div className="p-lg md:p-xxl space-y-xl max-w-5xl">
      {form.category && booking ? (
        <BookTypes type={type} onPick={pickBookType} onBack={() => setCategory("")} />
      ) : (
        form.category && <TypeStrip type={type} onBack={isTransporterUser ? null : () => setCategory("")} />
      )}
      {form.category && booking && <BookingNote b={booking} onSkip={dropBooking} />}

      {!form.category ? (
        <>
          {error && vehicles.length > 0 && <p role="alert" className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
          <CategoryChooser onPick={(t) => (setError(""), setCategory(t))} />
          {bookings.length > 0 && <BookingPicker list={bookings} onPick={(b) => (setError(""), pickBooking(b))} />}
        </>
      ) : form.category === "returnable" ? (
        <ReturnableLR vehicles={vehicles} clients={clients} crew={crew} extras={extras} outside={form.otherKind || false} booking={form.otherKind ? null : booking} />
      ) : (
      <>
      {error && !vehicles.length && <p className="text-error bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}

      <form onSubmit={handleSubmit} className="space-y-lg">

        <section aria-label="Step 1: Scan" className="space-y-md">
          <ScanLR
            photos={photos}
            setPhotos={setPhotos}
            onResult={applyScan}
            onRemove={(id) => setItems((rows) => {
              const left = rows.filter((r) => r._photo !== id);
              return left.length ? left : [emptyItem()];
            })}
            plain
            webcam={extras.webcam}
          />
          {scanNote && !(scanNote.legible && scanNote.count) && <ScanSummary note={scanNote} onClose={() => setScanNote(null)} />}
        </section>

        <Step n={2} title="Truck, Route and Invoice" vip done={Boolean((form.vehicleId || (form.category === "other" && form.otherVehicleNo.trim() && form.otherDriverName.trim())) && form.fromLocation.trim() && form.toLocation.trim() && is12(form.invoiceNo) && is12(form.ewayBillNo))}>
          <div className="space-y-lg [&_.input]:min-h-12 [&_.input]:text-[15px] [&_.input]:placeholder:text-[14px] [&_button[role=combobox]]:min-h-12 [&_button[role=combobox]]:text-[15px]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
            {form.category === "other" ? (
              <>
                <Field icon="user" label="Truck owner's company" ai={aiFilled.has("otherCompany")}>
                  <input className="input" list="other-companies" autoComplete="off" value={form.otherCompany} onChange={(e) => updateField("otherCompany", e.target.value)} placeholder="Pick from the list, or type a new name" maxLength={80} required />
                  <datalist id="other-companies">{others.companies.map((n) => <option key={n} value={n} />)}</datalist>
                </Field>
                <Field icon="truck" label="Truck number" ai={aiFilled.has("otherVehicleNo")}>
                  <input className="input uppercase" list="other-trucks" autoComplete="off" value={form.otherVehicleNo} onChange={(e) => pickOtherTruck(e.target.value)} placeholder="MH-14-XX-0000" maxLength={20} required />
                  <datalist id="other-trucks">{others.trucks.map((t) => <option key={t.vehicle_no} value={t.vehicle_no}>{[t.company, t.driver_name].filter(Boolean).join(" · ")}</option>)}</datalist>
                </Field>
                <Field icon="user" label="Driver name">
                  <input className="input" value={form.otherDriverName} onChange={(e) => updateField("otherDriverName", e.target.value)} placeholder="Name" maxLength={60} required />
                </Field>
                <Field icon="user" label="Driver mobile">
                  <input className="input" inputMode="tel" value={form.otherDriverPhone} onChange={(e) => updateField("otherDriverPhone", e.target.value)} placeholder="10-digit mobile" maxLength={14} required />
                </Field>
              </>
            ) : form.category === "transporter" ? (
              <>
                <Field icon="user" label={`${form.transporterKind === "line" ? "Line" : "Local"} transporter (company · owner)`}>
                  {isTransporterUser ? (
                    <div className="input bg-surface-container">{transporter ? `${transporter.name} · ${transporter.owner_name || ""}` : "Loading…"}</div>
                  ) : (
                    <Select
                      value={form.transporterId}
                      onChange={pickTransporter}
                      placeholder={transporters ? "Select transporter" : "Loading…"}
                      options={ofKind.map((t) => ({
                        value: String(t.id),
                        label: t.name,
                        hint: [t.owner_name, `${t.vehicles.length} truck${t.vehicles.length === 1 ? "" : "s"}`].filter(Boolean).join(" · "),
                      }))}
                    />
                  )}
                </Field>
                <Field icon="truck" label="Truck" ai={aiFilled.has("vehicleId")}>
                  <Select
                    value={form.vehicleId}
                    onChange={pickTruck}
                    find="Type truck number"
                    placeholder={transporter ? "Select truck" : "Pick the transporter first"}
                    options={(transporter?.vehicles || []).map((v) => ({
                      value: String(v.id),
                      label: v.vehicle_no,
                      hint: [transporter.name, transporter.owner_name, v.vehicle_type].filter(Boolean).join(" · "),
                    }))}
                  />
                </Field>
                <Field icon="pin" label="Trip">
                  <Select
                    value={form.transporterRateId}
                    onChange={pickTrip}
                    placeholder={transporter ? "Select trip" : "Pick the transporter first"}
                    options={(transporter?.rates || []).filter((r) => fits(r, transporter.vehicles.find((v) => String(v.id) === form.vehicleId))).map((r) => ({
                      value: String(r.id),
                      label: tripLabel(r),
                      hint: rateHint(r),
                    }))}
                  />
                </Field>
              </>
            ) : (
            <Field icon="truck" label={form.category === "local" ? "Local Vehicle" : "Line Vehicle"} sub="(All, with driver)" ai={aiFilled.has("vehicleId")}>
              <Select
                icon={<CarFront className="w-5 h-5 text-primary shrink-0" strokeWidth={2.2} />}
                value={form.vehicleId}
                onChange={(v) => updateField("vehicleId", v)}
                find="Type truck number"
                placeholder="Select vehicle"
                options={[
                  { value: "", label: "No vehicle yet", hint: "Assign one later" },
                  ...availableVehicles.map((v) => {
                    const b = bookings.find((x) => x.vehicle_id === v.id);
                    const t = crew?.trucks.find((x) => x.id === v.id);
                    const name = t?.away ? `No driver (on trip with ${t.away.vehicle_no})` : crew?.drivers.find((p) => p.id === t?.driver_id)?.name || v.driver_name || "no driver";
                    return {
                      value: String(v.id),
                      label: v.vehicle_no,
                      hint: b ? `Booked · LR ${b.lr_no} · ${b.driver_name}` : [v.vehicle_type, name, tripNote(t) || (!truckFree(v) && v.status.toLowerCase())].filter(Boolean).join(" · "),
                    };
                  }),
                ]}
              />
            </Field>
            )}
          </div>
          {crewTruck && <DriverCard key={crewTruck.id} crew={crew} truck={crewTruck} value={driver} onChange={setDriver} />}
          {form.category === "transporter" && trip && (
            <TripMoney trip={trip} gstPct={transporter.gst_pct} weightKg={sumWeightKg(items)} showMoney={isOfficeUser} />
          )}
          <div className="border-t border-hairline" aria-hidden="true" />
          {/* Always there; a Line transporter LR has its Trip instead (the trip knows its route). */}
          {(form.category !== "transporter" || (isLocal && !isTransporterUser)) && (
            <div>
              <label className="flex flex-col gap-xs text-sm">
                <span className="text-[15px] font-bold text-ink-secondary flex items-center gap-2 flex-wrap">
                  <SolidIcon name="pin" className="w-[22px] h-[22px] text-primary" />
                  Route
                  {route.id && route.how === "auto" && (
                    <span className="inline-flex items-center rounded bg-[#e8f7ee] text-[#15803d] text-[10.5px] font-bold uppercase tracking-wide px-1.5 py-0.5">
                      Suggested · check
                    </span>
                  )}
                </span>
                <Select
                  icon={<Route className="w-5 h-5 text-primary shrink-0" strokeWidth={2.2} />}
                  value={route.how === "off" ? "none" : route.id ? String(route.id) : ""}
                  onChange={pickRoute}
                  placeholder={form.consignorName.trim() ? "Pick the route" : "Pick the company first"}
                  options={[
                    { value: "none", label: "Not on rate card", hint: "Office sets the route at billing" },
                    ...rateRoutes.map((r) => ({ value: String(r.id), label: routeLabel(r) })),
                  ]}
                />
              </label>
              <p className="text-[13px] text-on-surface-variant mt-1.5 flex items-start gap-1.5">
                <Info className="w-4 h-4 mt-0.5 text-primary shrink-0" aria-hidden="true" />
                {route.id
                  ? (() => {
                      const r = cardRoute;
                      return r?.axle && axleOf(vehicleType) === r.axle
                        ? `${axleLabel(r.axle)} picked from the truck (${vehicleType}).`
                        : r?.axle && !vehicleType
                          ? `This route's rate depends on the truck — pick the vehicle to confirm ${axleLabel(r.axle)}.`
                          : "From and To come from this route.";
                    })()
                  : route.how === "off"
                    ? "Not on the rate card — Office will set the route when billing."
                    : !form.consignorName.trim()
                      ? "The routes of the company you pick come here."
                      : rateRoutes.length
                        ? "Pick the route for billing."
                        : "No saved routes for this company. Office will set the route when billing."}
              </p>
            </div>
          )}
          <div className="grid grid-cols-[1fr_auto_1fr] gap-2 md:gap-md items-end">
            <Field icon="pin" label="From" ai={aiFilled.has("fromLocation")}>
              <input
                className={`input ${onRoute ? "!bg-surface-container" : ""}`}
                readOnly={onRoute}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                value={form.fromLocation}
                onChange={(e) => updateField("fromLocation", e.target.value)}
                placeholder="Enter place"
                required
              />
            </Field>
            <span className="w-9 h-9 mb-1.5 rounded-[999px] bg-primary-container text-primary flex items-center justify-center" aria-hidden="true">
              <ArrowRight className="w-[18px] h-[18px]" strokeWidth={2.4} />
            </span>
            <Field icon="pin" label="To" ai={aiFilled.has("toLocation")}>
              <input
                className={`input ${onRoute ? "!bg-surface-container" : ""}`}
                readOnly={onRoute}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                value={form.toLocation}
                onChange={(e) => updateField("toLocation", e.target.value)}
                placeholder="Enter destination"
                required
              />
            </Field>
          </div>
          {(onRoute || trip) && <SmallPlaces form={form} set={updateField} ai={aiFilled} />}
          <Field icon="user" label="Consignor Name" ai={aiFilled.has("consignorName")}>
            <ClientCombobox
              value={form.consignorName}
              onChange={(v) => updateField("consignorName", v)}
              onPick={applyClient}
              clients={clients}
              required
            />
          </Field>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
            <Field icon="doc" label="Invoice No." ai={aiFilled.has("invoiceNo")}>
              <span className="relative block">
              <Hash className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-ink-mute pointer-events-none" aria-hidden="true" />
              <input className="input !pl-11" {...no12Props(form.invoiceNo, (v) => updateField("invoiceNo", v))} placeholder="12-digit invoice number" />
              </span>
            </Field>
            <Field icon="doc" label="E-way Bill No." ai={aiFilled.has("ewayBillNo")}>
              <input className="input" {...no12Props(form.ewayBillNo, (v) => updateField("ewayBillNo", v))} placeholder="12-digit e-way bill number" />
            </Field>
          </div>
          <button type="button" onClick={nextStep} className="btn-blue w-full min-h-[56px] rounded-[18px] px-5 flex items-center justify-center gap-3 text-[18px] font-bold relative active:scale-[0.98] transition focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/40">
            <CircleCheck className="w-6 h-6 [&_circle]:fill-white [&_circle]:stroke-white [&_path]:stroke-[#0843bd]" strokeWidth={2.6} aria-hidden="true" />
            Continue
            <ArrowRight className="absolute right-5 w-5 h-5" aria-hidden="true" />
          </button>
          </div>
        </Step>

        <Step n={3} title="Receiving Company" done={Boolean(form.consigneeName.trim())}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
            <div className="space-y-md">
              <Field label="Consignee Name" ai={aiFilled.has("consigneeName")}>
                <input
                  className="input"
                  value={form.consigneeName}
                  onChange={(e) => updateField("consigneeName", e.target.value)}
                  required
                />
              </Field>
              <Field label="Consignee Address" ai={aiFilled.has("consigneeAddress")}>
                <input
                  className="input"
                  value={form.consigneeAddress}
                  onChange={(e) => updateField("consigneeAddress", e.target.value)}
                />
              </Field>
              <Field label="Consignee GST No." ai={aiFilled.has("consigneeGstin")}>
                <input
                  className="input uppercase"
                  value={form.consigneeGstin}
                  onChange={(e) => updateField("consigneeGstin", e.target.value)}
                  maxLength={15}
                  placeholder="15-digit GSTIN"
                />
              </Field>
            </div>
            <div className="space-y-md">
              <div className="text-sm">
                <p className="font-medium text-on-surface-variant mb-xs">Sending company (from step 2)</p>
                <p className="input bg-surface-container truncate">{form.consignorName || "Not picked yet"}</p>
              </div>
              <Field label="Consignor Address" ai={aiFilled.has("consignorAddress")}>
                <input
                  className="input"
                  value={form.consignorAddress}
                  onChange={(e) => updateField("consignorAddress", e.target.value)}
                />
              </Field>
              <Field label="Consignor GST No." ai={aiFilled.has("consignorGstin")}>
                <input
                  className="input uppercase"
                  value={form.consignorGstin}
                  onChange={(e) => updateField("consignorGstin", e.target.value)}
                  maxLength={15}
                  placeholder="15-digit GSTIN"
                />
              </Field>
            </div>
          </div>
        </Step>

        <Step n={4} title="Goods" tag={aiFilled.has("items") && <CheckTag />} done={items.some((i) => !isBlankItem(i)) && !items.some(noName)}>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setItems((rows) => [...rows, emptyItem()])}
              className="text-sm text-primary hover:text-primary-press font-medium"
            >
              + Add row
            </button>
          </div>
          {/* Phones: one card per goods line, labelled fields in two columns */}
          <div className="md:hidden space-y-3">
            {items.map((item, i) => (
              <div key={i} className="rounded-lg border border-hairline bg-surface-container-low p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold uppercase tracking-wider text-ink-mute">Item {i + 1}</span>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems((rows) => rows.filter((_, idx) => idx !== i))}
                      className="text-[12.5px] font-semibold text-error px-2 py-1 -mr-2"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <MobileItemField label="Said to Contain">
                  <input
                    className={`input ${noName(item) ? "!border-error !bg-error-container/40" : ""}`}
                    data-goods
                    placeholder="Goods name (must fill)"
                    value={item.saidToContain}
                    onChange={(e) => updateItem(i, "saidToContain", e.target.value)}
                  />
                </MobileItemField>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    ["noOfPkgs", "Quantity", "decimal"],
                    ["invoiceNo", "Invoice No.", "text"],
                    ["invoiceValue", "Transactional Value (₹)", "decimal"],
                    ["weightKg", "Weight (Kg)", "decimal"],
                    ["ratePerKg", "Rate / Kg", "decimal"],
                    ["freightAmount", "Freight (₹)", "decimal"],
                  ].map(([key, label, mode]) => (
                    <MobileItemField key={key} label={label}>
                      <input
                        className="input"
                        inputMode={mode}
                        value={item[key]}
                        onChange={(e) => updateItem(i, key, e.target.value)}
                        {...(key === "invoiceNo" && no12Props(item[key], (v) => updateItem(i, key, v), false))}
                      />
                    </MobileItemField>
                  ))}
                </div>
                <MobileItemField label="Remarks">
                  <input className="input" value={item.remarks} onChange={(e) => updateItem(i, "remarks", e.target.value)} />
                </MobileItemField>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="text-xs text-on-surface-variant uppercase tracking-wider border-b border-hairline">
                  {ITEM_COLS.map(([, label]) => (
                    <th key={label} className="py-sm pr-sm whitespace-nowrap">{label}</th>
                  ))}
                  <th className="py-sm"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {items.map((item, i) => (
                  <tr key={i}>
                    {ITEM_COLS.map(([key, , width]) => (
                      <td key={key} className="py-xs pr-sm" style={{ minWidth: width }}>
                        <input className={`input-sm ${key === "saidToContain" && noName(item) ? "!border-error !bg-error-container/40" : ""}`} {...(key === "saidToContain" && { "data-goods": true, placeholder: "Must fill" })} value={item[key]} onChange={(e) => updateItem(i, key, e.target.value)} {...(key === "invoiceNo" && no12Props(item[key], (v) => updateItem(i, key, v), false))} />
                      </td>
                    ))}
                    <td className="py-xs">
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((rows) => rows.filter((_, idx) => idx !== i))}
                          className="text-error text-xs"
                        >
                          ✕
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap justify-end gap-x-lg gap-y-1 text-sm font-semibold text-ink-secondary">
            <span>Transactional Value: ₹{invoiceValue.toLocaleString("en-IN")}</span>
            <span>Total Freight: ₹{totalAmount.toLocaleString("en-IN")}</span>
          </div>
        </Step>

        <Step n={5} title="Other Details" done={Boolean(form.invoiceDate)}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-lg">
            <LrDate value={form.lrDate} onChange={(v) => updateField("lrDate", v)} />
            <Field label="Transactional Value (₹) — sum of goods lines">
              <input className="input bg-surface-container" readOnly value={invoiceValue ? invoiceValue.toLocaleString("en-IN") : ""} placeholder="Fill value in each goods line" />
            </Field>
            <Field label="Taxes (₹)" ai={aiFilled.has("invoiceTax")}>
              <input
                className="input"
                inputMode="decimal"
                value={form.invoiceTax}
                onChange={(e) => updateField("invoiceTax", e.target.value)}
              />
            </Field>
            <Field label="Total Value (₹)">
              <input
                className="input"
                inputMode="decimal"
                value={invoiceTotal}
                onChange={(e) => updateField("invoiceTotal", e.target.value)}
              />
            </Field>
            <Field label="Invoice Date" ai={aiFilled.has("invoiceDate")}>
              <input type="date" className="input" required={!!badDate} value={form.invoiceDate} onChange={(e) => updateField("invoiceDate", e.target.value)} />
              {badDate && !form.invoiceDate && <p role="alert" className="mt-1.5 text-[15px] font-semibold text-error">The photo was read as {niceDate(badDate)}. Please type the right date.</p>}
            </Field>
            <Field label="PO No." ai={aiFilled.has("refNo")}>
              <input className="input" value={form.refNo} onChange={(e) => updateField("refNo", e.target.value)} placeholder="Purchase order no." />
            </Field>
            {extras.seal && (
            <Field label="Vehicle Seal No." ai={aiFilled.has("sealNo")}>
              <input className="input" value={form.sealNo} onChange={(e) => updateField("sealNo", e.target.value)} />
            </Field>
            )}
            {extras.packing && (
            <Field label="Method of Packing" ai={aiFilled.has("packing")}>
              <input className="input" value={form.packing} onChange={(e) => updateField("packing", e.target.value)} placeholder="Loose / pallets / crates" />
            </Field>
            )}
            {showFreightTerms && (
            <Field label="Freight Terms" ai={aiFilled.has("freightTerms")}>
              <Select
                value={form.freightTerms}
                onChange={(v) => updateField("freightTerms", v)}
                options={[
                  { value: "Paid", label: "Paid", hint: "Freight paid at booking" },
                  { value: "To Pay", label: "To Pay", hint: "Consignee pays on delivery" },
                  { value: "To Be Billed", label: "To Be Billed", hint: "Invoiced to the party later" },
                ]}
              />
            </Field>
            )}
          </div>
          <p className="text-xs text-on-surface-variant bg-surface-container rounded-lg px-md py-sm">
            With a vehicle selected, the LR goes straight to <strong>In Transit</strong>. Without
            one it's saved as <strong>Draft</strong> — mark it In Transit later from the LR page.
          </p>
          {showRemarks || form.remarks ? (
            <Field label="Remarks" ai={aiFilled.has("remarks")}>
              <textarea
                className="input"
                rows={2}
                autoFocus={showRemarks && !form.remarks}
                value={form.remarks}
                onChange={(e) => updateField("remarks", e.target.value)}
              />
            </Field>
          ) : (
            <button type="button" onClick={() => setShowRemarks(true)} className="inline-flex items-center gap-1.5 min-h-11 text-[15px] font-semibold text-primary">
              <Plus className="w-4 h-4" strokeWidth={2.6} /> Remarks
            </button>
          )}
        </Step>

        <section className="bg-surface rounded-xl border border-hairline shadow-[0_12px_30px_-18px_rgb(4_20_92/0.5)] p-lg space-y-md">
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-md text-[14px]">
            {[
              ["Truck", truckNo || "No truck yet"],
              ["Driver", form.category === "other" ? form.otherDriverName || "—" : booking ? booking.driver_name : (driver || own)?.name || "—"],
              ["Company", form.consignorName || "—"],
              ["Route", form.fromLocation || form.toLocation ? `${form.fromLocation || "?"} → ${form.toLocation || "?"}` : "—"],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[12px] text-on-surface-variant">{k}</dt>
                <dd className="font-bold text-ink-secondary break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {error && <p role="alert" className="text-error font-medium bg-error-container/40 px-md py-sm rounded-lg">{error}</p>}
        <div className="flex justify-end gap-md [&>button]:min-h-12">
          <button
            type="button"
            onClick={() => router.back()}
            className="px-xl py-md rounded-full border border-hairline text-on-surface-variant"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 sm:flex-none btn-blue px-xl py-md rounded-full font-bold disabled:opacity-60"
          >
            {saving ? "Saving…" : "Create Lorry Receipt"}
          </button>
        </div>
        </section>
      </form>
      </>
      )}
      </div>
    </div>
  );
}

// Transporter LR: per-ton and weight-limit trips need the weight; Office also sees the trip's money.
function TripMoney({ trip, gstPct, weightKg, showMoney }) {
  const rates = tripRates(trip, weightKg);
  const m = tripMoney({ unit: trip.unit, clientRate: rates.clientRate, payRate: rates.payRate, gstPct, weightKg });
  const perTon = rates.needsWeight;
  return (
    <div className="rounded-lg bg-[#faf5ff] border border-[#e9d5ff] px-md py-sm text-[13px] text-[#581c87] flex flex-wrap gap-x-lg gap-y-1">
      <span className="font-semibold">
        {!perTon
          ? "Paid per trip"
          : !(weightKg > 0)
            ? "Paid by weight — fill Weight (Kg) in the goods lines"
            : trip.unit === "ton"
              ? `${m.qty} ton`
              : `${weightKg / 1000} t — ${rates.above ? "above" : "up to"} ${trip.slab_kg / 1000} t rate`}
      </span>
      {showMoney && (!perTon || weightKg > 0) && (
        <>
          <span>{m.get == null ? "Client rate missing (set it in Billing)" : `Client pays ${rupees(m.get)}`}</span>
          <span>
            {m.pay == null ? "Transporter rate missing (set it in Transporters)" : `Transporter gets ${rupees(m.pay)}`}
            {m.gst ? ` + ${gstPct}% GST ${rupees(m.gst)} = ${rupees(m.payTotal)}` : ""}
          </span>
          {m.profit != null && <span className="font-semibold">Our profit {rupees(m.profit)}</span>}
        </>
      )}
    </div>
  );
}

// Truck Booking: this LR takes the booked number, truck and driver.
function BookingNote({ b, onSkip }) {
  return (
    <section aria-label={`Booked LR ${b.lr_no}`} className="btn-blue rounded-[22px] px-5 pt-4 pb-2 sm:pb-4 flex items-center gap-x-5 flex-wrap">
      <div>
        <p className="text-[12px] font-semibold text-white/80">Booked LR No.</p>
        <p className="text-[34px] leading-none font-extrabold">{b.lr_no}</p>
      </div>
      <div className="min-w-0 flex-1 border-l border-white/25 pl-5">
        <p className="text-[17px] font-bold whitespace-nowrap">{b.vehicle_no}</p>
        <p className="text-[14px] text-white/90">{b.driver_name}</p>
        <p className="text-[14px] text-white/90">{b.driver_phone}</p>
      </div>
      <button type="button" onClick={onSkip} className="w-full sm:w-auto min-h-11 text-left text-[13px] font-semibold underline text-white/90">
        Don't use this booking
      </button>
    </section>
  );
}

// Booked trucks waiting for the client's invoice: tap one to make its LR.
function BookingPicker({ list, onPick }) {
  return (
    <section className="space-y-md max-w-4xl">
      <h2 className="text-lg font-semibold text-ink-secondary">Booked LRs, waiting for invoice ({list.length})</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {list.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onPick(b)}
            className="rounded-[20px] border border-hairline bg-white px-4 py-3 text-left flex items-center gap-4 hover:border-primary active:scale-[0.98] transition"
          >
            <span className="min-w-[52px] h-[52px] px-2 rounded-[16px] bg-primary-container text-primary text-[20px] font-extrabold flex items-center justify-center">{b.lr_no}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-ink-secondary">{b.vehicle_no}</span>
              <span className="block text-[13px] text-on-surface-variant truncate">{b.driver_name}</span>
            </span>
            <ChevronRight className="w-5 h-5 text-primary shrink-0" strokeWidth={2.6} />
          </button>
        ))}
      </div>
    </section>
  );
}

// Top of the form: the chosen LR type in the light colour of the card that was tapped, with a Back arrow to the type list.
function TypeStrip({ type, onBack }) {
  const c = typeInfo(type);
  if (!c) return null;
  return (
    <div role="status" aria-label={`LR type: ${c.label}`} className={`rounded-xl border px-md py-sm md:px-lg flex items-center gap-md min-h-[72px] text-ink-secondary ${c.tile}`}>
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Back" title="Back" className="w-11 h-11 rounded-[999px] bg-white border border-line flex items-center justify-center shrink-0 hover:bg-surface-container active:scale-95 transition">
          <ArrowLeft className="w-6 h-6" strokeWidth={2.5} />
        </button>
      )}
      <span className={`w-11 h-11 rounded-[999px] flex items-center justify-center shrink-0 ${c.tileIcon}`}>
        <c.Icon className="w-6 h-6" strokeWidth={2.2} />
      </span>
      <p className="min-w-0 text-[22px] md:text-[26px] font-extrabold leading-tight tracking-wide uppercase">{c.label}</p>
    </div>
  );
}

// A booked truck: pick the LR type at the top; number, truck and driver stay, the routes follow the type.
function BookTypes({ type, onPick, onBack }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back" title="Back" className="w-11 h-11 rounded-[999px] bg-white border border-hairline text-primary flex items-center justify-center shrink-0 active:scale-95 transition">
          <ArrowLeft className="w-6 h-6" strokeWidth={2.5} />
        </button>
        <h2 id="book-type" className="text-lg font-semibold text-ink-secondary">Which LR for this truck?</h2>
      </div>
      <div role="radiogroup" aria-labelledby="book-type" className="grid grid-cols-3 gap-2 sm:gap-4">
        {BOOK_TYPES.map(typeInfo).map((c) => {
          const on = c.value === type;
          return (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(c.value)}
              className={`relative min-h-[104px] rounded-[20px] border-[2.5px] px-1 py-3 flex flex-col items-center justify-center gap-2 active:scale-[0.98] transition ${c.tile} ${on ? "!border-primary shadow-[0_6px_14px_-8px_rgb(30_60_140/0.5)]" : "opacity-70"}`}
            >
              {on && <CircleCheck className="absolute top-1.5 right-1.5 w-6 h-6 text-white fill-primary" strokeWidth={2.2} />}
              <span className={`w-12 h-11 rounded-[14px] flex items-center justify-center ${c.tileIcon}`}>
                <c.Icon className="w-7 h-7" strokeWidth={2.2} />
              </span>
              <span className="text-[15px] sm:text-[19px] leading-tight font-extrabold text-ink-secondary">{c.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// First step of a new LR: the LR types. "Other" opens its kinds.
function CategoryChooser({ onPick }) {
  const [others, setOthers] = useState(false);
  return (
    <section className="space-y-md">
      <div className="flex items-center gap-3">
        {others && (
          <button type="button" onClick={() => setOthers(false)} aria-label="Back" title="Back" className="w-11 h-11 rounded-[999px] bg-white border border-hairline text-primary flex items-center justify-center shrink-0 active:scale-95 transition">
            <ArrowLeft className="w-6 h-6" strokeWidth={2.5} />
          </button>
        )}
        <h2 className="text-lg font-semibold text-ink-secondary">{others ? "Which Other LR?" : "What kind of LR is this?"}</h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-4xl">
        {(others ? OTHER_KINDS : LR_CATEGORIES).map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => (c.value === "other" ? setOthers(true) : onPick(c.value))}
            className={`text-left rounded-[26px] border-[1.5px] ${c.tile} shadow-[0_6px_14px_-8px_rgb(30_60_140/0.35)] hover:-translate-y-0.5 active:scale-[0.98] focus-visible:ring-4 focus-visible:ring-primary/40 focus:outline-none pl-4 pr-4 min-h-[92px] flex items-center gap-4 sm:gap-5 transition`}
          >
            <span className={`w-[80px] h-[66px] rounded-[22px] flex items-center justify-center shrink-0 ${c.tileIcon}`}>
              {c.Icon === Route ? <RouteIcon /> : <c.Icon className="w-11 h-11" strokeWidth={2.2} />}
            </span>
            <span className="block min-w-0 flex-1 text-[21px] sm:text-[23px] leading-tight font-extrabold text-ink-secondary">{c.label}</span>
            <ChevronRight className={`w-7 h-7 shrink-0 !bg-transparent ${c.tileIcon}`} strokeWidth={3} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}

// Two pins joined by a winding road (Line).
function RouteIcon() {
  return (
    <svg viewBox="0 0 48 40" className="w-[58px] h-[48px]" fill="none" aria-hidden="true">
      <path d="M8 30.5c0 3 1.5 4.5 4 4.5h20a5.5 5.5 0 0 0 0-11H24a4 4 0 0 1 0-8h7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path fill="currentColor" fillRule="evenodd" d="M8.5 9a7 7 0 0 0-7 7c0 5 5 9.5 6 11.8a1.1 1.1 0 0 0 2 0c1-2.3 6-6.8 6-11.8a7 7 0 0 0-7-7zm0 10a3 3 0 1 1 0-6 3 3 0 0 1 0 6z" />
      <path fill="currentColor" fillRule="evenodd" d="M39 1a7 7 0 0 0-7 7c0 5 5 9.5 6 11.8a1.1 1.1 0 0 0 2 0c1-2.3 6-6.8 6-11.8a7 7 0 0 0-7-7zm0 10a3 3 0 1 1 0-6 3 3 0 0 1 0 6z" />
    </svg>
  );
}

function ScanSummary({ note, onClose }) {
  const unclear = note.unclearFields.length ? note.unclearFields.join(", ") : "";
  const good = note.legible && note.count > 0;
  return (
    <div
      className={`rounded-lg border px-4 py-3 text-[13px] flex gap-3 items-start ${
        good ? "border-amber-200 bg-amber-50 text-amber-900" : "border-[#f8d4d4] bg-[#fdf2f2] text-[#991b1b]"
      }`}
    >
      <div className="flex-1 space-y-1">
        <p className="font-semibold">
          {!note.legible
            ? "The photo was hard to read. Please retake it in good light with the whole LR in the frame."
            : note.count
              ? `Filled ${note.count} field${note.count === 1 ? "" : "s"} from ${note.photo > 1 ? `photo ${note.photo}` : "the photo"}. Please check the highlighted fields before saving.`
              : "Couldn't find LR details in this photo. Please retake it or fill the form by hand."}
        </p>
        {unclear && <p>Couldn't read clearly: {unclear}.</p>}
        {note.vehicleNote && <p>{note.vehicleNote}</p>}
      </div>
      <button type="button" onClick={onClose} className="text-[12px] font-semibold underline shrink-0">
        Dismiss
      </button>
    </div>
  );
}

function MobileItemField({ label, children }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-[12px] font-medium text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}
