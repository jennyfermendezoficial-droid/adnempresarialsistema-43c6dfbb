import { subirImagen, esImagen } from "@/lib/cloudinary";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { ArrowLeft, Plus, Trash2, Upload, Loader2, Play, CheckCircle2, Circle, Link as LinkIcon, Paperclip, FileText, Save, Pencil, Youtube, ChevronDown, ChevronUp, Search, EllipsisVertical, GripVertical, FolderInput, X, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useServerFn } from "@tanstack/react-start";
import { createBunnyVideoForUpload, getBunnyPublicConfig, deleteBunnyVideo, getBunnyVideoStatus } from "@/lib/bunny.functions";

interface Curso { id: string; nombre: string; descripcion: string | null; image_url: string | null; color_cover: string | null; grupo_id?: string | null; tipo?: string }
interface Modulo { id: string; curso_id: string; nombre: string; descripcion: string | null; orden: number }
interface Recurso { tipo: "link" | "archivo"; nombre: string; url: string }
interface Leccion { id: string; modulo_id: string; nombre: string; descripcion: string | null; bunny_video_id: string | null; orden: number; duracion_min: number | null; recursos_adjuntos: Recurso[] | null }

// Acepta el enlace de Loom (share o embed) o el código de inserción completo
const loomId = (v: string) => v.match(/loom\.com\/(?:share|embed)\/([0-9a-f]{32})/i)?.[1] ?? null;

// El almacenamiento no acepta tildes, ñ ni símbolos en la ruta; el nombre original se guarda en el recurso
const nombreSeguro = (nombre: string) =>
  nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]/g, "_");

const extension = (nombre: string) => nombre.match(/\.([a-z0-9]{1,5})$/i)?.[1].toUpperCase() ?? "";

// Una clase sin video cuyo primer recurso es un archivo se muestra como documento
const documentoDe = (l: Leccion | null) => {
  const r = l && !l.bunny_video_id ? l.recursos_adjuntos?.[0] : null;
  return r?.tipo === "archivo" ? r : null;
};

export function CursoDetalle({
  cursoId,
  volver,
  volverLabel,
  onVolver,
}: {
  cursoId: string;
  volver?: boolean;
  volverLabel?: string;
  onVolver?: () => void;
}) {
  const { session, role } = useAuth();
  const isStaff = role === "admin" || role === "soporte";
  const uid = session?.user.id;

  const createBunny = useServerFn(createBunnyVideoForUpload);
  const getBunnyCfg = useServerFn(getBunnyPublicConfig);
  const removeBunny = useServerFn(deleteBunnyVideo);
  const getBunnyStatus = useServerFn(getBunnyVideoStatus);

  const [curso, setCurso] = useState<Curso | null>(null);
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [lecciones, setLecciones] = useState<Leccion[]>([]);
  const [completadas, setCompletadas] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<Leccion | null>(null);
  const [bunnyCfg, setBunnyCfg] = useState<{ libraryId: string; cdnHostname: string } | null>(null);
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [editLec, setEditLec] = useState<{ descripcion: string } | null>(null);
  const [savingLec, setSavingLec] = useState(false);
  const [uploadingRecurso, setUploadingRecurso] = useState(false);
  const [subiendoDoc, setSubiendoDoc] = useState<string | null>(null);
  const [videoStatus, setVideoStatus] = useState<{ ready: boolean; failed: boolean; encodeProgress: number; status: number } | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [busqueda, setBusqueda] = useState("");
  const [moviendo, setMoviendo] = useState<Modulo | null>(null);
  const [destinos, setDestinos] = useState<{ id: string; nombre: string }[]>([]);
  const [destinoId, setDestinoId] = useState("");
  const [guardandoMov, setGuardandoMov] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingModId = useRef<string | null>(null);
  const playerIframeRef = useRef<HTMLIFrameElement>(null);
  const autoCompletedRef = useRef<Set<string>>(new Set());

  useEffect(() => { getBunnyCfg().then(setBunnyCfg).catch(() => {}); }, []); // eslint-disable-line

  // Abre el módulo de la clase que se está viendo
  useEffect(() => {
    if (active?.modulo_id) setAbiertos((s) => (s.has(active.modulo_id) ? s : new Set(s).add(active.modulo_id)));
  }, [active?.modulo_id]);

  const miniatura = (l: Leccion) => {
    const v = l.bunny_video_id;
    if (!v) return null;
    const yt = v.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{6,})/);
    if (yt) return `https://img.youtube.com/vi/${yt[1]}/mqdefault.jpg`;
    if (/^[0-9a-f-]{20,}$/i.test(v) && bunnyCfg) return `https://${bunnyCfg.cdnHostname}/${v}/thumbnail.jpg`;
    return null;
  };

  const formatoDuracion = (min: number) => {
    const total = Math.max(0, Math.round(min * 60));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  // Silencia errores conocidos de player.js cuando el iframe se desmonta
  // al cambiar de clase (postMessage sobre contentWindow null).
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      const msg = e.message || "";
      const src = (e.filename || "") + " " + (e.error?.stack || "");
      if (msg.includes("postMessage") && /player[._]?js/i.test(src)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const reason = e.reason;
      const text = typeof reason === "string" ? reason : (reason?.message || "") + " " + (reason?.stack || "");
      if (text.includes("postMessage") && /player[._]?js/i.test(text)) {
        e.preventDefault();
      }
    };
    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  // Player.js: escucha timeupdate del iframe de Bunny y marca completada al 90%
  useEffect(() => {
    if (!active?.bunny_video_id) return;
    if (!/^[0-9a-f-]{20,}$/i.test(active.bunny_video_id)) return;
    if (!playerIframeRef.current) return;
    if (!videoStatus?.ready) return;
    let cancelled = false;
    let detach: (() => void) | null = null;
    (async () => {
      try {
        const mod = await import("player.js");
        if (cancelled || !playerIframeRef.current) return;
        const PlayerCtor = (mod as unknown as { Player: new (el: HTMLIFrameElement) => { on: (ev: string, cb: (d: { seconds: number; duration: number }) => void) => void; off: (ev: string) => void } }).Player;
        const p = new PlayerCtor(playerIframeRef.current);
        const lecId = active.id;
        const onTime = (data: { seconds: number; duration: number }) => {
          try {
          if (!data?.duration || !data?.seconds) return;
          const pct = data.seconds / data.duration;
          if (pct >= 0.9 && !autoCompletedRef.current.has(lecId) && !completadas.has(lecId)) {
            autoCompletedRef.current.add(lecId);
            marcarCompletada(active);
          }
          } catch { /* noop */ }
        };
        p.on("timeupdate", onTime);
        detach = () => { try { p.off("timeupdate"); } catch { /* noop */ } };
      } catch { /* noop */ }
    })();
    return () => { cancelled = true; if (detach) detach(); };
  }, [active?.id, videoStatus?.ready]); // eslint-disable-line

  // Poll Bunny encoding status for the active lesson
  useEffect(() => {
    setVideoStatus(null);
    if (!active?.bunny_video_id) return;
    if (!/^[0-9a-f-]{20,}$/i.test(active.bunny_video_id)) return; // sólo IDs Bunny
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = async () => {
      try {
        const s = await getBunnyStatus({ data: { videoId: active.bunny_video_id! } });
        if (cancelled) return;
        setVideoStatus(s);
        if (!s.ready && !s.failed) {
          timer = setTimeout(check, 5000);
        }
      } catch {
        if (!cancelled) timer = setTimeout(check, 8000);
      }
    };
    check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [active?.id, active?.bunny_video_id]); // eslint-disable-line

  useEffect(() => {
    (async () => {
      const { data: c } = await supabase.from("cursos").select("*").eq("id", cursoId).maybeSingle();
      setCurso((c as Curso) ?? null);
      const { data: mods } = await supabase.from("modulos_curso").select("*").eq("curso_id", cursoId).order("orden");
      const modList = (mods as Modulo[]) ?? [];
      setModulos(modList);
      const ids = modList.map((m) => m.id);
      if (ids.length) {
        const { data: lecs } = await supabase.from("lecciones").select("*").in("modulo_id", ids).order("orden");
        const lecList = (lecs as Leccion[]) ?? [];
        setLecciones(lecList);
        setActive((prev) => prev ?? lecList[0] ?? null);
        if (uid && lecList.length) {
          const { data: prog } = await supabase
            .from("progreso_lecciones")
            .select("leccion_id,completada")
            .eq("usuario_id", uid)
            .in("leccion_id", lecList.map((l) => l.id));
          setCompletadas(new Set(((prog ?? []) as { leccion_id: string; completada: boolean }[]).filter((p) => p.completada).map((p) => p.leccion_id)));
        }
      } else {
        setLecciones([]);
      }
    })();
  }, [cursoId, uid]);

  const crearModulo = async () => {
    const nombre = prompt("Nombre del módulo (ej: Módulo 1 - Fundamentos)");
    if (!nombre) return;
    const { data, error } = await supabase
      .from("modulos_curso")
      .insert({ curso_id: cursoId, nombre, orden: modulos.length })
      .select()
      .single();
    if (error) return toast.error(error.message);
    setModulos((m) => [...m, data as Modulo]);
  };

  const borrarModulo = async (id: string) => {
    if (!confirm("¿Eliminar módulo y sus clases?")) return;
    const { error } = await supabase.from("modulos_curso").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setModulos((m) => m.filter((x) => x.id !== id));
    setLecciones((l) => l.filter((x) => x.modulo_id !== id));
  };

  const renombrarModulo = async (m: Modulo) => {
    const nombre = prompt("Nuevo nombre del módulo", m.nombre)?.trim();
    if (!nombre || nombre === m.nombre) return;
    const { error } = await supabase.from("modulos_curso").update({ nombre }).eq("id", m.id);
    if (error) return toast.error(error.message);
    setModulos((arr) => arr.map((x) => (x.id === m.id ? { ...x, nombre } : x)));
    toast.success("Módulo renombrado");
  };

  // Mantener presionada el asa y arrastrar (en celular, presión larga)
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const ordenarModulos = async ({ active: a, over }: DragEndEvent) => {
    if (!over || a.id === over.id) return;
    const idx = modulos.findIndex((x) => x.id === a.id);
    const dest = modulos.findIndex((x) => x.id === over.id);
    if (idx < 0 || dest < 0) return;
    const antes = modulos;
    const nuevos = arrayMove(modulos, idx, dest);
    const conOrden = nuevos.map((x, i) => ({ ...x, orden: i }));
    const cambiados = conOrden.filter((x) => antes.find((o) => o.id === x.id)?.orden !== x.orden);
    setModulos(conOrden);
    const res = await Promise.all(
      cambiados.map((x) =>
        supabase.from("modulos_curso").update({ orden: x.orden }).eq("id", x.id),
      ),
    );
    const err = res.find((r) => r.error)?.error;
    if (err) {
      toast.error(err.message);
      setModulos(antes);
    }
  };

  const abrirMover = async (m: Modulo) => {
    setMoviendo(m);
    setDestinoId("");
    setDestinos([]);
    const { data, error } = await supabase
      .from("cursos")
      .select("id,nombre")
      .eq("tipo", curso?.tipo ?? "curso")
      .neq("id", cursoId)
      .order("orden");
    if (error) return toast.error(error.message);
    setDestinos((data as { id: string; nombre: string }[]) ?? []);
  };

  const confirmarMover = async () => {
    if (!moviendo || !destinoId) return;
    setGuardandoMov(true);
    const { count, error: countErr } = await supabase
      .from("modulos_curso")
      .select("id", { count: "exact", head: true })
      .eq("curso_id", destinoId);
    if (countErr) {
      setGuardandoMov(false);
      return toast.error(countErr.message);
    }
    const { error } = await supabase
      .from("modulos_curso")
      .update({ curso_id: destinoId, orden: count ?? 0 })
      .eq("id", moviendo.id);
    setGuardandoMov(false);
    if (error) return toast.error(error.message);
    const destino = destinos.find((d) => d.id === destinoId)?.nombre ?? "otro curso";
    const idsMovidas = new Set(
      lecciones.filter((l) => l.modulo_id === moviendo.id).map((l) => l.id),
    );
    setModulos((arr) => arr.filter((x) => x.id !== moviendo.id));
    setLecciones((arr) => arr.filter((l) => l.modulo_id !== moviendo.id));
    setCompletadas((s) => new Set([...s].filter((id) => !idsMovidas.has(id))));
    if (active?.modulo_id === moviendo.id) setActive(null);
    setMoviendo(null);
    toast.success(`Módulo movido a «${destino}»`);
  };

  // Arrastre de clases: se pueden ordenar y pasar de un módulo a otro
  const [arrastrada, setArrastrada] = useState<Leccion | null>(null);
  const [moduloDestino, setModuloDestino] = useState<string | null>(null);
  const leccionesAntes = useRef<Leccion[]>([]);
  // La clase puede ocultarse al pasar a un módulo cerrado, por eso se recuerda aquí
  const idArrastrada = useRef<string | null>(null);
  const esClase = (a: { id: string | number }) => idArrastrada.current === a.id;

  const tipoDe = (x: { data: { current?: Record<string, unknown> } } | null) =>
    x?.data.current?.tipo as "modulo" | "leccion" | "zona" | undefined;

  // Módulo al que apunta lo que está debajo del cursor (una clase, la lista o la cabecera)
  const moduloBajo = (over: DragOverEvent["over"]) => {
    if (!over) return null;
    const tipo = tipoDe(over);
    if (tipo === "leccion") return lecciones.find((l) => l.id === over.id)?.modulo_id ?? null;
    if (tipo === "zona") return (over.data.current?.moduloId as string) ?? null;
    if (tipo === "modulo") return String(over.id);
    return null;
  };

  const deteccion: CollisionDetection = (args) => {
    const de = (t: string) => args.droppableContainers.filter((c) => tipoDe(c) === t);
    if (!esClase(args.active)) return closestCenter({ ...args, droppableContainers: de("modulo") });
    const bajo = pointerWithin({ ...args, droppableContainers: [...de("leccion"), ...de("zona")] });
    const clase = bajo.find(
      (c) => tipoDe(args.droppableContainers.find((d) => d.id === c.id) ?? null) === "leccion",
    );
    if (clase) return [clase];
    const zona = bajo[0] && args.droppableContainers.find((d) => d.id === bajo[0].id);
    if (zona) {
      const moduloId = zona.data.current?.moduloId;
      const suyas = de("leccion").filter(
        (c) => lecciones.find((l) => l.id === c.id)?.modulo_id === moduloId,
      );
      return suyas.length ? closestCenter({ ...args, droppableContainers: suyas }) : [bajo[0]];
    }
    const cabecera = pointerWithin({ ...args, droppableContainers: de("modulo") });
    if (cabecera.length) return cabecera;
    if (args.pointerCoordinates) return [];
    return closestCenter({ ...args, droppableContainers: [...de("leccion"), ...de("zona")] });
  };

  const empezarArrastre = ({ active: a }: DragStartEvent) => {
    if (tipoDe(a) !== "leccion") return;
    idArrastrada.current = String(a.id);
    leccionesAntes.current = lecciones;
    setArrastrada(lecciones.find((l) => l.id === a.id) ?? null);
  };

  // Mientras se arrastra solo se marca el módulo de destino; la clase se mueve al soltarla.
  // Así la lista no cambia de tamaño a mitad del arrastre y no rebota entre módulos.
  const arrastrarSobre = ({ active: a, over }: DragOverEvent) => {
    if (!esClase(a)) return;
    const destino = over && over.id !== a.id ? moduloBajo(over) : null;
    setModuloDestino((d) => (d === destino ? d : destino));
  };

  const cancelarArrastre = () => {
    idArrastrada.current = null;
    setArrastrada(null);
    setModuloDestino(null);
  };

  const terminarArrastre = async (e: DragEndEvent) => {
    if (!esClase(e.active)) return ordenarModulos(e);
    const { active: a, over } = e;
    const antes = leccionesAntes.current;
    idArrastrada.current = null;
    setArrastrada(null);
    setModuloDestino(null);
    if (!over) return;
    const origen = lecciones.find((l) => l.id === a.id);
    const destino = over.id === a.id ? origen?.modulo_id : moduloBajo(over);
    if (!origen || !destino) return;
    let lista = lecciones;
    if (destino === origen.modulo_id) {
      if (tipoDe(over) === "leccion" && over.id !== a.id) {
        const i = lista.findIndex((l) => l.id === a.id);
        const j = lista.findIndex((l) => l.id === over.id);
        if (i >= 0 && j >= 0) lista = arrayMove(lista, i, j);
      }
    } else {
      // Pasa a otro módulo: antes o después de la clase de debajo, o al final del módulo
      const resto = lista.filter((l) => l.id !== a.id);
      let pos = -1;
      if (tipoDe(over) === "leccion") {
        const i = resto.findIndex((l) => l.id === over.id);
        const r = a.rect.current.translated;
        const abajo = r ? r.top + r.height / 2 > over.rect.top + over.rect.height / 2 : true;
        if (i >= 0) pos = i + (abajo ? 1 : 0);
      }
      if (pos < 0) {
        let ultima = -1;
        resto.forEach((l, i) => {
          if (l.modulo_id === destino) ultima = i;
        });
        pos = ultima >= 0 ? ultima + 1 : resto.length;
      }
      const movida = { ...origen, modulo_id: destino };
      lista = [...resto.slice(0, pos), movida, ...resto.slice(pos)];
    }
    const cuenta = new Map<string, number>();
    lista = lista.map((l) => {
      const n = cuenta.get(l.modulo_id) ?? 0;
      cuenta.set(l.modulo_id, n + 1);
      return l.orden === n ? l : { ...l, orden: n };
    });
    setLecciones(lista);
    const cambiadas = lista.filter((l) => {
      const o = antes.find((x) => x.id === l.id);
      return !o || o.orden !== l.orden || o.modulo_id !== l.modulo_id;
    });
    if (!cambiadas.length) return;
    const res = await Promise.all(
      cambiadas.map((l) => {
        const o = antes.find((x) => x.id === l.id);
        const cambios =
          o && o.modulo_id !== l.modulo_id
            ? { orden: l.orden, modulo_id: l.modulo_id }
            : { orden: l.orden };
        return supabase.from("lecciones").update(cambios).eq("id", l.id);
      }),
    );
    const err = res.find((r) => r.error)?.error;
    if (err) {
      toast.error(err.message);
      return setLecciones(antes);
    }
    const movida = lista.find((l) => l.id === a.id);
    const deAntes = antes.find((l) => l.id === a.id);
    if (movida && deAntes && movida.modulo_id !== deAntes.modulo_id) {
      if (active?.id === movida.id) setActive(movida);
      setAbiertos((s) => new Set(s).add(movida.modulo_id));
      const nombre = modulos.find((m) => m.id === movida.modulo_id)?.nombre ?? "otro módulo";
      toast.success(`Clase movida a «${nombre}»`);
    }
  };

  const moverLeccionAModulo = async (l: Leccion, destino: Modulo) => {
    const orden =
      Math.max(-1, ...lecciones.filter((x) => x.modulo_id === destino.id).map((x) => x.orden)) + 1;
    const { error } = await supabase
      .from("lecciones")
      .update({ modulo_id: destino.id, orden })
      .eq("id", l.id);
    if (error) return toast.error(error.message);
    const movida = { ...l, modulo_id: destino.id, orden };
    setLecciones((arr) => [...arr.filter((x) => x.id !== l.id), movida]);
    if (active?.id === l.id) setActive(movida);
    setAbiertos((s) => new Set(s).add(destino.id));
    toast.success(`Clase movida a «${destino.nombre}»`);
  };

  const subirLeccion = (modId: string) => {
    pendingModId.current = modId;
    fileInputRef.current?.click();
  };

  const agregarLeccionURL = async (modId: string) => {
    const pegado = prompt("Pega la URL del video (YouTube, Loom o MP4 directo)");
    if (!pegado) return;
    const loom = loomId(pegado);
    const url = loom ? `https://www.loom.com/share/${loom}` : pegado.trim();
    const nombre = prompt("Nombre de la clase", "Nueva clase");
    if (!nombre) return;
    const orden = lecciones.filter((l) => l.modulo_id === modId).length;
    const { data, error } = await supabase
      .from("lecciones")
      .insert({ modulo_id: modId, nombre, bunny_video_id: url, orden })
      .select()
      .single();
    if (error) return toast.error(error.message);
    const nueva = data as Leccion;
    setLecciones((l) => [...l, nueva]);
    if (!active) setActive(nueva);
    toast.success("Clase agregada");
  };

  const onFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const modId = pendingModId.current;
    if (!file || !modId) return;
    const nombre = prompt("Nombre de la clase", file.name.replace(/\.[^.]+$/, ""));
    if (!nombre) return;
    try {
      setUploadingFor(modId);
      setUploadPct(0);
      const cred = await createBunny({ data: { title: nombre } });
      const tus = await import("tus-js-client");
      await new Promise<void>((resolve, reject) => {
        const upload = new tus.Upload(file, {
          endpoint: "https://video.bunnycdn.com/tusupload",
          retryDelays: [0, 3000, 5000, 10000, 20000],
          headers: {
            AuthorizationSignature: cred.authorizationSignature,
            AuthorizationExpire: String(cred.authorizationExpire),
            VideoId: cred.videoId,
            LibraryId: String(cred.libraryId),
          },
          metadata: { filetype: file.type, title: nombre },
          onError: (err: Error) => reject(err),
          onProgress: (sent: number, total: number) => setUploadPct(Math.round((sent / total) * 100)),
          onSuccess: () => resolve(),
        });
        upload.start();
      });
      const orden = lecciones.filter((l) => l.modulo_id === modId).length;
      const { data, error } = await supabase
        .from("lecciones")
        .insert({ modulo_id: modId, nombre, bunny_video_id: cred.videoId, orden })
        .select()
        .single();
      if (error) throw error;
      const nueva = data as Leccion;
      setLecciones((l) => [...l, nueva]);
      if (!active) setActive(nueva);
      toast.success("Clase subida");
    } catch (err) {
      toast.error((err as Error).message || "Error subiendo el video");
    } finally {
      setUploadingFor(null);
      setUploadPct(0);
      pendingModId.current = null;
    }
  };

  const documentoInputRef = useRef<HTMLInputElement>(null);
  const moduloDelDocumento = useRef<string | null>(null);

  const elegirDocumento = (modId: string) => {
    moduloDelDocumento.current = modId;
    documentoInputRef.current?.click();
  };

  const onDocumento = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const modId = moduloDelDocumento.current;
    if (!file || !modId) return;
    const nombre = prompt("Nombre del documento", file.name.replace(/\.[^.]+$/, ""))?.trim();
    if (!nombre) return;
    try {
      setSubiendoDoc(modId);
      const id = crypto.randomUUID();
      const path = `${cursoId}/${id}/${Date.now()}-${nombreSeguro(file.name)}`;
      const archivos = supabase.storage.from("course-media");
      const { error: upErr } = await archivos.upload(path, file, { upsert: false });
      if (upErr) throw upErr;
      const { data: signed, error: signErr } = await archivos.createSignedUrl(
        path,
        60 * 60 * 24 * 365 * 10,
      );
      if (signErr) throw signErr;
      const recursos: Recurso[] = [{ tipo: "archivo", nombre: file.name, url: signed.signedUrl }];
      const orden =
        Math.max(-1, ...lecciones.filter((l) => l.modulo_id === modId).map((l) => l.orden)) + 1;
      const { data, error } = await supabase
        .from("lecciones")
        .insert({
          id,
          modulo_id: modId,
          nombre,
          orden,
          recursos_adjuntos: recursos as unknown as never,
        })
        .select()
        .single();
      if (error) throw error;
      const nueva = data as unknown as Leccion;
      setLecciones((l) => [...l, nueva]);
      setAbiertos((s) => new Set(s).add(modId));
      setActive(nueva);
      toast.success("Documento subido");
    } catch (err) {
      const msg = (err as Error).message || "";
      toast.error(
        /maximum allowed size|too large/i.test(msg)
          ? "El documento es demasiado pesado."
          : msg || "Error subiendo el documento",
      );
    } finally {
      setSubiendoDoc(null);
      moduloDelDocumento.current = null;
    }
  };

  const borrarLeccion = async (l: Leccion) => {
    const aviso = documentoDe(l) ? "¿Eliminar este documento?" : "¿Eliminar clase y su video?";
    if (!confirm(aviso)) return;
    try {
      if (l.bunny_video_id && /^[0-9a-f-]{20,}$/i.test(l.bunny_video_id)) {
        await removeBunny({ data: { videoId: l.bunny_video_id } }).catch(() => {});
      }
      const { error } = await supabase.from("lecciones").delete().eq("id", l.id);
      if (error) throw error;
      setLecciones((arr) => arr.filter((x) => x.id !== l.id));
      if (active?.id === l.id) setActive(null);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const marcarCompletada = async (lec: Leccion) => {
    if (!uid) return;
    const ya = completadas.has(lec.id);
    const nueva = !ya;
    setCompletadas((s) => {
      const n = new Set(s);
      if (nueva) n.add(lec.id); else n.delete(lec.id);
      return n;
    });
    await supabase.from("progreso_lecciones").upsert({
      usuario_id: uid,
      leccion_id: lec.id,
      completada: nueva,
      fecha_completada: nueva ? new Date().toISOString() : null,
    });
  };

  const updateActive = (patch: Partial<Leccion>) => {
    if (!active) return;
    const next = { ...active, ...patch } as Leccion;
    setActive(next);
    setLecciones((arr) => arr.map((l) => (l.id === next.id ? next : l)));
  };

  const guardarDescripcion = async () => {
    if (!active || !editLec) return;
    setSavingLec(true);
    const { error } = await supabase.from("lecciones").update({ descripcion: editLec.descripcion }).eq("id", active.id);
    setSavingLec(false);
    if (error) return toast.error(error.message);
    updateActive({ descripcion: editLec.descripcion });
    setEditLec(null);
    toast.success("Descripción guardada");
  };

  const addRecurso = async (r: Recurso) => {
    if (!active) return;
    const recursos = [...(active.recursos_adjuntos ?? []), r];
    const { error } = await supabase.from("lecciones").update({ recursos_adjuntos: recursos as unknown as never }).eq("id", active.id);
    if (error) return toast.error(error.message);
    updateActive({ recursos_adjuntos: recursos });
  };

  const removeRecurso = async (idx: number) => {
    if (!active) return;
    const recursos = (active.recursos_adjuntos ?? []).filter((_, i) => i !== idx);
    const { error } = await supabase.from("lecciones").update({ recursos_adjuntos: recursos as unknown as never }).eq("id", active.id);
    if (error) return toast.error(error.message);
    updateActive({ recursos_adjuntos: recursos });
  };

  const agregarLink = async () => {
    const url = prompt("URL del enlace (https://…)");
    if (!url) return;
    const nombre = prompt("Nombre del enlace", url) || url;
    await addRecurso({ tipo: "link", nombre, url });
  };

  const recursoFileRef = useRef<HTMLInputElement>(null);
  const onRecursoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !active) return;
    try {
      setUploadingRecurso(true);
      if (esImagen(file)) {
        const url = await subirImagen(file, "adn/cursos");
        await addRecurso({ tipo: "archivo", nombre: file.name, url });
        toast.success("Archivo subido");
        return;
      }
      const path = `${cursoId}/${active.id}/${Date.now()}-${nombreSeguro(file.name)}`;
      const { error: upErr } = await supabase.storage.from("course-media").upload(path, file, { upsert: false });
      if (upErr) throw upErr;
      const { data: signed, error: signErr } = await supabase.storage.from("course-media").createSignedUrl(path, 60 * 60 * 24 * 365);
      if (signErr) throw signErr;
      await addRecurso({ tipo: "archivo", nombre: file.name, url: signed.signedUrl });
      toast.success("Archivo subido");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setUploadingRecurso(false);
    }
  };

  const totalLec = lecciones.length;
  const hechas = completadas.size;
  const pct = totalLec ? Math.round((hechas / totalLec) * 100) : 0;
  const documento = documentoDe(active);
  const esPdf = !!documento && extension(documento.nombre) === "PDF";

  return (
    <div className="min-h-screen">
      <input ref={fileInputRef} type="file" accept="video/*" hidden onChange={onFileChosen} />
      <input ref={recursoFileRef} type="file" hidden onChange={onRecursoFile} />
      <input
        ref={documentoInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.zip"
        hidden
        onChange={onDocumento}
      />

      {/* Header con portada */}
      <div className="relative h-56 overflow-hidden">
        {curso?.image_url ? (
          <img src={curso.image_url} alt={curso.nombre} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full" style={{ background: `linear-gradient(135deg, ${curso?.color_cover || "#7C6BFF"}, var(--violet-2))` }} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-background/20" />
        <div className="absolute inset-x-0 bottom-0 p-6 max-w-6xl mx-auto">
          {volver && (onVolver ? (
            <button
              onClick={onVolver}
              className="inline-flex items-center gap-1 text-sm text-white/90 hover:text-white mb-2"
            >
              <ArrowLeft className="w-4 h-4" /> {volverLabel || "Volver"}
            </button>
          ) : (
            <Link to="/cursos" search={curso?.grupo_id ? { modulo: curso.grupo_id } : {}} className="inline-flex items-center gap-1 text-sm text-white/90 hover:text-white mb-2">
              <ArrowLeft className="w-4 h-4" /> {volverLabel || "Volver a cursos"}
            </Link>
          ))}
          <h1 className="text-3xl md:text-4xl font-bold text-white drop-shadow">{curso?.nombre || "Curso"}</h1>
          {curso?.descripcion && <p className="text-white/80 text-sm mt-1 max-w-2xl">{curso.descripcion}</p>}
          <div className="mt-3 flex items-center gap-3 text-xs text-white/90">
            <div className="h-1.5 w-48 rounded-full bg-white/20 overflow-hidden">
              <div className="h-full bg-violet-gradient" style={{ width: `${pct}%` }} />
            </div>
            <span>{hechas}/{totalLec} clases · {pct}%</span>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto p-6 grid lg:grid-cols-3 gap-6">
        {/* Reproductor */}
        <div className="lg:col-span-2 space-y-4">
          <div
            className={`rounded-2xl overflow-hidden ${documento ? "border bg-card" : "bg-black"} ${esPdf ? "h-[75vh]" : "aspect-video"}`}
          >
            {documento && esPdf ? (
              <iframe
                key={documento.url}
                src={`${documento.url}#navpanes=0&view=FitH`}
                title={active?.nombre}
                className="w-full h-full"
              />
            ) : documento ? (
              <div className="w-full h-full grid place-items-center text-center p-6">
                <div className="space-y-3 max-w-sm">
                  <FileText className="w-12 h-12 mx-auto text-violet" />
                  <p className="font-semibold break-words">{documento.nombre}</p>
                  <a
                    href={documento.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-violet-gradient text-white text-sm"
                  >
                    <ExternalLink className="w-4 h-4" /> Abrir documento
                  </a>
                </div>
              </div>
            ) : active?.bunny_video_id ? (
              loomId(active.bunny_video_id) ? (
                <iframe
                  key={active.bunny_video_id}
                  src={`https://www.loom.com/embed/${loomId(active.bunny_video_id)}`}
                  className="w-full h-full"
                  allow="fullscreen"
                  allowFullScreen
                />
              ) : /youtube\.com|youtu\.be/.test(active.bunny_video_id) ? (
                <iframe
                  src={active.bunny_video_id.replace("watch?v=", "embed/").replace("youtu.be/", "youtube.com/embed/")}
                  className="w-full h-full"
                  allowFullScreen
                />
              ) : /^[0-9a-f-]{20,}$/i.test(active.bunny_video_id) && bunnyCfg ? (
                videoStatus?.failed ? (
                  <div className="w-full h-full grid place-items-center text-white/80 text-center p-6">
                    <div>
                      <p className="font-semibold">El video falló al procesarse</p>
                      <p className="text-xs opacity-70 mt-1">Vuelve a subirlo, por favor.</p>
                    </div>
                  </div>
                ) : videoStatus && !videoStatus.ready ? (
                  <div className="w-full h-full grid place-items-center text-white/80 text-center p-6">
                    <div className="space-y-3 max-w-sm">
                      <Loader2 className="w-8 h-8 animate-spin mx-auto" />
                      <p className="font-semibold">Procesando video… {videoStatus.encodeProgress}%</p>
                      <p className="text-xs opacity-70">
                        Bunny está transcodificando el archivo. Esto puede tardar varios minutos según el tamaño. La página se actualiza sola cuando esté listo.
                      </p>
                      <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                        <div className="h-full bg-violet-gradient transition-all" style={{ width: `${videoStatus.encodeProgress}%` }} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <iframe
                    key={active.bunny_video_id}
                    ref={playerIframeRef}
                    src={`https://iframe.mediadelivery.net/embed/${bunnyCfg.libraryId}/${active.bunny_video_id}?autoplay=false&playerjs=true`}
                    className="w-full h-full"
                    allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
                    allowFullScreen
                  />
                )
              ) : (
                <video src={active.bunny_video_id} controls className="w-full h-full" />
              )
            ) : (
              <div className="w-full h-full grid place-items-center text-white/60">
                {totalLec === 0 ? "Sin clases aún" : "Selecciona una clase"}
              </div>
            )}
          </div>

          {active && (
            <div className="rounded-2xl border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">{active.nombre}</h2>
                  {editLec ? (
                    <textarea
                      value={editLec.descripcion}
                      onChange={(e) => setEditLec({ descripcion: e.target.value })}
                      rows={4}
                      className="mt-2 w-full px-3 py-2 rounded-lg border bg-background text-sm resize-none"
                      placeholder="Descripción de la clase…"
                    />
                  ) : (
                    active.descripcion && <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap">{active.descripcion}</p>
                  )}
                </div>
                <button
                  onClick={() => marcarCompletada(active)}
                  className={`text-sm px-3 py-1.5 rounded-lg flex items-center gap-1 ${completadas.has(active.id) ? "bg-violet-gradient text-white" : "border"}`}
                >
                  {completadas.has(active.id) ? <CheckCircle2 className="w-4 h-4"/> : <Circle className="w-4 h-4"/>}
                  {completadas.has(active.id) ? "Completada" : "Marcar completada"}
                </button>
              </div>

              {isStaff && (
                <div className="mt-3 flex gap-2">
                  {editLec ? (
                    <>
                      <button onClick={guardarDescripcion} disabled={savingLec} className="text-xs px-3 py-1.5 rounded-lg bg-violet-gradient text-white flex items-center gap-1">
                        {savingLec ? <Loader2 className="w-3 h-3 animate-spin"/> : <Save className="w-3 h-3"/>} Guardar
                      </button>
                      <button onClick={() => setEditLec(null)} className="text-xs px-3 py-1.5 rounded-lg border">Cancelar</button>
                    </>
                  ) : (
                    <button onClick={() => setEditLec({ descripcion: active.descripcion ?? "" })} className="text-xs px-3 py-1.5 rounded-lg border flex items-center gap-1">
                      <Pencil className="w-3 h-3"/> Editar descripción
                    </button>
                  )}
                  <button onClick={agregarLink} className="text-xs px-3 py-1.5 rounded-lg border flex items-center gap-1">
                    <LinkIcon className="w-3 h-3"/> Añadir link
                  </button>
                  <button onClick={() => recursoFileRef.current?.click()} disabled={uploadingRecurso} className="text-xs px-3 py-1.5 rounded-lg border flex items-center gap-1">
                    {uploadingRecurso ? <Loader2 className="w-3 h-3 animate-spin"/> : <Paperclip className="w-3 h-3"/>} Subir archivo
                  </button>
                </div>
              )}

              {documento && esPdf && (
                <a
                  href={documento.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-violet-gradient text-white"
                >
                  <ExternalLink className="w-3 h-3" /> Abrir en otra pestaña
                </a>
              )}

              {(active.recursos_adjuntos?.length ?? 0) > (documento ? 1 : 0) && (
                <div className="mt-4 space-y-1.5">
                  <div className="text-xs uppercase tracking-wider opacity-60">Recursos</div>
                  {(active.recursos_adjuntos ?? []).map((r, i) => r !== documento && (
                    <div key={i} className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-muted/30 text-sm">
                      {r.tipo === "link" ? <LinkIcon className="w-3.5 h-3.5 opacity-60"/> : <FileText className="w-3.5 h-3.5 opacity-60"/>}
                      <a href={r.url} target="_blank" rel="noreferrer" className="flex-1 truncate hover:underline">{r.nombre}</a>
                      {isStaff && (
                        <button onClick={() => removeRecurso(i)} className="opacity-40 hover:opacity-100">
                          <Trash2 className="w-3 h-3"/>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sidebar de módulos */}
        <aside className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Contenido del curso</h3>
            {isStaff && (
              <div className="flex items-center gap-1.5">
                {curso?.tipo === "aula" && (
                  <a
                    href="https://www.loom.com/looms/videos"
                    target="_blank"
                    rel="noreferrer"
                    title="Abre los videos de la cuenta de Loom para copiar el enlace"
                    className="text-xs px-2 py-1 rounded border flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Abrir Loom
                  </a>
                )}
                <button onClick={crearModulo} className="text-xs px-2 py-1 rounded border flex items-center gap-1">
                  <Plus className="w-3 h-3"/>Módulo
                </button>
              </div>
            )}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 opacity-40" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar contenido"
              className="w-full pl-3 pr-9 py-2.5 rounded-xl border bg-card text-sm outline-none focus:border-violet-400"
            />
          </div>

          {modulos.length === 0 && (
            <div className="text-center text-sm text-muted-foreground border border-dashed rounded-xl p-6">
              Aún no hay módulos.
            </div>
          )}

          <DndContext
            sensors={sensores}
            collisionDetection={deteccion}
            onDragStart={empezarArrastre}
            onDragOver={arrastrarSobre}
            onDragEnd={terminarArrastre}
            onDragCancel={cancelarArrastre}
          >
            <SortableContext
              items={modulos.map((m) => m.id)}
              strategy={verticalListSortingStrategy}
            >
              {modulos.map((m, idx) => {
                const todas = lecciones.filter((l) => l.modulo_id === m.id);
                const q = busqueda.trim().toLowerCase();
                const lecs = q ? todas.filter((l) => l.nombre.toLowerCase().includes(q)) : todas;
                if (q && lecs.length === 0) return null;
                const done = todas.filter((l) => completadas.has(l.id)).length;
                const pct = todas.length ? Math.round((done / todas.length) * 100) : 0;
                const abierto = q ? true : abiertos.has(m.id);
                return (
                  <Ordenable
                    key={m.id}
                    id={m.id}
                    datos={{ tipo: "modulo" }}
                    disabled={!isStaff || !!q}
                    className={`rounded-xl border bg-card overflow-hidden${arrastrada && arrastrada.modulo_id !== m.id && moduloDestino === m.id ? " ring-2 ring-violet-400/60" : ""}`}
                  >
                    {(asaModulo) => (
                      <>
                        <div className="px-3 py-3 flex items-center gap-3 bg-muted/30">
                          {asaModulo}
                          <button
                            onClick={() => setAbiertos((s) => { const n = new Set(s); n.has(m.id) ? n.delete(m.id) : n.add(m.id); return n; })}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left"
                          >
                            <span className="w-8 h-8 shrink-0 rounded-full border grid place-items-center text-xs font-semibold opacity-80">
                              {idx + 1}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block font-semibold text-sm truncate">{m.nombre}</span>
                              <span className="flex items-center gap-2 mt-1">
                                <span className="text-[11px] opacity-60 w-8">{pct}%</span>
                                <span className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
                                  <span className="block h-full bg-violet-gradient" style={{ width: `${pct}%` }} />
                                </span>
                              </span>
                            </span>
                            {abierto ? <ChevronUp className="w-4 h-4 opacity-60 shrink-0"/> : <ChevronDown className="w-4 h-4 opacity-60 shrink-0"/>}
                          </button>
                          {isStaff && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                disabled={uploadingFor !== null}
                                onClick={() => subirLeccion(m.id)}
                                title="Subir video (Bunny)"
                                className="p-1.5 rounded border hover:bg-muted disabled:opacity-50"
                              >
                                {uploadingFor === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin"/> : <Upload className="w-3.5 h-3.5"/>}
                              </button>
                              <button
                                onClick={() => agregarLeccionURL(m.id)}
                                title="Agregar clase por URL (YouTube/Loom/MP4)"
                                className="p-1.5 rounded border hover:bg-muted"
                              >
                                <Youtube className="w-3.5 h-3.5"/>
                              </button>
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  title="Más opciones del módulo"
                                  className="p-1.5 rounded border hover:bg-muted outline-none"
                                >
                                  <EllipsisVertical className="w-3.5 h-3.5" />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-52">
                                  <DropdownMenuItem
                                    onClick={() => renombrarModulo(m)}
                                    className="flex items-center gap-2 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" /> Renombrar
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => abrirMover(m)}
                                    className="flex items-center gap-2 cursor-pointer"
                                  >
                                    <FolderInput className="w-3.5 h-3.5" /> Mover a otro curso
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                              <button onClick={() => borrarModulo(m.id)} className="p-1.5 rounded opacity-50 hover:opacity-100">
                                <Trash2 className="w-3.5 h-3.5"/>
                              </button>
                            </div>
                          )}
                        </div>
                        {uploadingFor === m.id && (
                          <div className="px-4 py-1 text-xs text-muted-foreground border-t">Subiendo… {uploadPct}%</div>
                        )}
                        {abierto && (
                          <>
                            <SortableContext
                              items={lecs.map((l) => l.id)}
                              strategy={verticalListSortingStrategy}
                            >
                              <ZonaClases moduloId={m.id} className="p-2 space-y-2 border-t">
                                {lecs.map((l) => {
                                  const isActive = active?.id === l.id;
                                  const ok = completadas.has(l.id);
                                  const thumb = miniatura(l);
                                  const doc = documentoDe(l);
                                  return (
                                    <Ordenable
                                      key={l.id}
                                      id={l.id}
                                      as="li"
                                      datos={{ tipo: "leccion" }}
                                      fantasma
                                      disabled={!isStaff || !!q}
                                      className={`flex items-center gap-2 p-2 rounded-xl transition-colors ${isActive ? "bg-muted" : "hover:bg-muted/50"}`}
                                    >
                                      {(asaClase) => (
                                        <>
                                          {asaClase}
                                          <button onClick={() => setActive(l)} className="flex-1 min-w-0 text-left flex items-center gap-3">
                                            <span className="relative w-[86px] h-[52px] shrink-0 rounded-lg overflow-hidden bg-muted grid place-items-center">
                                              {thumb ? (
                                                <img
                                                  src={thumb}
                                                  alt=""
                                                  loading="lazy"
                                                  className="w-full h-full object-cover"
                                                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                                                />
                                              ) : doc ? (
                                                <span
                                                  className={`grid place-items-center gap-0.5 text-violet text-[10px] font-semibold ${isActive ? "invisible" : ""}`}
                                                >
                                                  <FileText className="w-5 h-5" />
                                                  {extension(doc.nombre)}
                                                </span>
                                              ) : (
                                                <Play className="w-5 h-5 opacity-40" />
                                              )}
                                              {isActive ? (
                                                <span className="absolute inset-0 bg-black/55 grid place-items-center gap-0.5 text-white text-[10px] font-semibold">
                                                  {doc ? (
                                                    <FileText className="w-4 h-4" />
                                                  ) : (
                                                    <Play className="w-4 h-4 fill-current" />
                                                  )}
                                                  {doc ? "Viendo ahora" : "Tocando ahora"}
                                                </span>
                                              ) : l.duracion_min ? (
                                                <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-white text-[10px]">
                                                  {formatoDuracion(l.duracion_min)}
                                                </span>
                                              ) : null}
                                            </span>
                                            <span className="flex-1 min-w-0 text-sm leading-snug line-clamp-2">{l.nombre}</span>
                                          </button>
                                          {ok ? (
                                            <CheckCircle2 className="w-4 h-4 text-violet shrink-0"/>
                                          ) : (
                                            <Circle className="w-4 h-4 opacity-30 shrink-0"/>
                                          )}
                                          {isStaff && modulos.length > 1 && (
                                            <DropdownMenu>
                                              <DropdownMenuTrigger
                                                title="Mover la clase a otro módulo"
                                                className="p-1 rounded opacity-50 hover:opacity-100 outline-none"
                                              >
                                                <FolderInput className="w-3.5 h-3.5" />
                                              </DropdownMenuTrigger>
                                              <DropdownMenuContent align="end" className="w-60">
                                                <DropdownMenuLabel className="text-xs font-normal opacity-70">
                                                  Mover a otro módulo
                                                </DropdownMenuLabel>
                                                {modulos
                                                  .filter((o) => o.id !== m.id)
                                                  .map((o) => (
                                                    <DropdownMenuItem
                                                      key={o.id}
                                                      onClick={() => moverLeccionAModulo(l, o)}
                                                      className="cursor-pointer"
                                                    >
                                                      <span className="truncate">{o.nombre}</span>
                                                    </DropdownMenuItem>
                                                  ))}
                                              </DropdownMenuContent>
                                            </DropdownMenu>
                                          )}
                                          {isStaff && (
                                            <button onClick={() => borrarLeccion(l)} className="p-1 opacity-40 hover:opacity-100">
                                              <Trash2 className="w-3 h-3"/>
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </Ordenable>
                                  );
                                })}
                                {lecs.length === 0 && (
                                  <li className="px-4 py-3 text-xs text-muted-foreground italic">
                                    {arrastrada ? "Suelta aquí la clase" : "Sin clases todavía"}
                                  </li>
                                )}
                              </ZonaClases>
                            </SortableContext>
                            {isStaff && !q && (
                              <div className="px-2 pb-2">
                                <button
                                  disabled={subiendoDoc !== null}
                                  onClick={() => elegirDocumento(m.id)}
                                  title="PDF, Word, Excel, PowerPoint, texto o ZIP"
                                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed text-xs hover:bg-muted disabled:opacity-50"
                                >
                                  {subiendoDoc === m.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <FileText className="w-3.5 h-3.5" />
                                  )}
                                  {subiendoDoc === m.id ? "Subiendo documento…" : "Subir documento"}
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </Ordenable>
                );
              })}
            </SortableContext>
            {typeof document !== "undefined" &&
              createPortal(
                <DragOverlay>
                  {arrastrada ? (
                    <div className="flex items-center gap-3 p-2 rounded-xl border bg-card shadow-xl ring-2 ring-violet-400/60 cursor-grabbing">
                      <GripVertical className="w-4 h-4 opacity-40 shrink-0" />
                      <span className="w-[86px] h-[52px] shrink-0 rounded-lg overflow-hidden bg-muted grid place-items-center">
                        {miniatura(arrastrada) ? (
                          <img
                            src={miniatura(arrastrada)!}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : documentoDe(arrastrada) ? (
                          <FileText className="w-5 h-5 text-violet" />
                        ) : (
                          <Play className="w-5 h-5 opacity-40" />
                        )}
                      </span>
                      <span className="flex-1 min-w-0 text-sm leading-snug line-clamp-2">
                        {arrastrada.nombre}
                      </span>
                    </div>
                  ) : null}
                </DragOverlay>,
                document.body,
              )}
          </DndContext>
        </aside>
      </div>

      {moviendo && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm grid place-items-center p-4"
          onClick={() => !guardandoMov && setMoviendo(null)}
        >
          <div
            className="bg-card border rounded-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3 border-b">
              <h3 className="font-semibold">Mover módulo a otro curso</h3>
              <button
                onClick={() => setMoviendo(null)}
                disabled={guardandoMov}
                className="opacity-60 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm">
                <span className="font-semibold">{moviendo.nombre}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {lecciones.filter((l) => l.modulo_id === moviendo.id).length} clases
                </span>
              </p>
              <div>
                <label className="text-xs font-medium">Curso de destino</label>
                <select
                  value={destinoId}
                  onChange={(e) => setDestinoId(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-background text-sm"
                >
                  <option value="">Elige un curso…</option>
                  {destinos.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                Se mueven también todas sus clases, videos y recursos, y se conserva el progreso de
                los alumnos. El módulo quedará al final del curso de destino y solo lo verán quienes
                tengan acceso a ese curso.
              </div>
            </div>
            <div className="px-5 py-3 border-t flex justify-end gap-2">
              <button
                onClick={() => setMoviendo(null)}
                disabled={guardandoMov}
                className="px-3 py-2 rounded-lg border text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={confirmarMover}
                disabled={!destinoId || guardandoMov}
                className="px-3 py-2 rounded-lg bg-violet-gradient text-white text-sm flex items-center gap-1 disabled:opacity-50"
              >
                {guardandoMov && <Loader2 className="w-3 h-3 animate-spin" />}
                Mover
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Fila que se puede arrastrar para ordenar; quien la usa decide dónde va el asa
function Ordenable({
  id,
  disabled,
  as = "div",
  datos,
  fantasma,
  className,
  children,
}: {
  id: string;
  disabled?: boolean;
  as?: "div" | "li";
  datos?: Record<string, unknown>;
  fantasma?: boolean;
  className?: string;
  children: (asa: React.ReactNode) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled, data: datos });
  const Tag = as;
  const asa = disabled ? null : (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      title="Mantén presionado y arrastra para ordenar"
      className="p-1 -ml-1 rounded shrink-0 cursor-grab active:cursor-grabbing touch-none opacity-40 hover:opacity-100"
    >
      <GripVertical className="w-4 h-4" />
    </button>
  );
  return (
    <Tag
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        position: "relative",
        zIndex: isDragging ? 20 : undefined,
      }}
      className={`${className ?? ""}${isDragging ? (fantasma ? " opacity-30" : " shadow-xl ring-2 ring-violet-400/60 bg-card") : ""}`}
    >
      {children(asa)}
    </Tag>
  );
}

// Lista de clases de un módulo; también recibe clases arrastradas desde otro módulo
function ZonaClases({
  moduloId,
  className,
  children,
}: {
  moduloId: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `zona:${moduloId}`, data: { tipo: "zona", moduloId } });
  return (
    <ul ref={setNodeRef} className={className}>
      {children}
    </ul>
  );
}
