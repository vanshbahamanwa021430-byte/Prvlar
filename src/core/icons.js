// Line icons from Lucide (ISC licence, https://lucide.dev), rendered as inline SVG strings so they work offline.
import {
  House, Camera, Image, Library, BookOpen, BookOpenText, ClipboardCheck, LayoutGrid, BrainCircuit, Sparkles, Lightbulb, MessageCircle,
  Send, Share, Upload, Download, Moon, Sun, Monitor, Search, Plus, Ellipsis, EllipsisVertical, Crosshair, Network, X, Eye,
  EyeOff, CircleCheck, Circle, Bookmark, ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, ChevronDown, Settings, FileText,
  NotebookPen, StickyNote, ZoomIn, ZoomOut, Maximize, ListTree, ChartColumn, Trophy, Timer, Trash2, Info, TriangleAlert,
  RotateCcw, Plug, Server, Key, Target, Workflow, MonitorSmartphone, HardDrive, Clock, Check, Map as MapIcon, Lock, Pencil,
  GraduationCap, Flame, Phone, Heart, Layers, CalendarDays, ListTodo, Volume2, VolumeX, Play, Pause, Square, Bell, BellOff,
  Award, TrendingUp, Type, Zap, CircleX, Headphones, SkipForward, Coffee, RefreshCw, Hourglass, Code, Bug, SquareTerminal, FlaskConical, Cloud, CloudOff, LogIn, LogOut, User, ShieldCheck
  , Menu, Mic, MicOff, Route, Flag, Copy, Rocket
} from 'lucide';

// Lumina Orb (24x24): circular orb, 4-point guiding spark crest, eyes, and smile.
const LUMINA_ORB_NODE = [
  ['circle', { cx: '12', cy: '14', r: '7' }],
  ['path', { d: 'M12 1.2l.95 2.05L15 4.2l-2.05.95L12 7.2l-.95-2.05L9 4.2l2.05-.95Z' }],
  ['circle', { cx: '9.5', cy: '13.2', r: '.8', fill: 'currentColor', stroke: 'none' }],
  ['circle', { cx: '14.5', cy: '13.2', r: '.8', fill: 'currentColor', stroke: 'none' }],
  ['path', { d: 'M9.3 16c.75.95 1.65 1.4 2.7 1.4s1.95-.45 2.7-1.4' }]
];

const NODES = {
  menu: Menu, mic: Mic, micOff: MicOff, route: Route, flag: Flag, copy: Copy, rocket: Rocket, crosshair: Crosshair, home: House, library: Library, study: BookOpen, read: BookOpenText, test: ClipboardCheck, more: LayoutGrid, brain: BrainCircuit, smarty: LUMINA_ORB_NODE,
  sparkles: Sparkles, bulb: Lightbulb, chat: MessageCircle, send: Send, share: Share, upload: Upload, download: Download,
  moon: Moon, sun: Sun, monitor: Monitor, search: Search, plus: Plus, dots: Ellipsis, dotsV: EllipsisVertical, focus: Crosshair,
  network: Network, x: X, eye: Eye, eyeOff: EyeOff, checkCircle: CircleCheck, circle: Circle, bookmark: Bookmark,
  back: ArrowLeft, next: ArrowRight, chevL: ChevronLeft, chevR: ChevronRight, chevD: ChevronDown, settings: Settings,
  file: FileText, camera: Camera, image: Image, note: NotebookPen, sticky: StickyNote, zoomIn: ZoomIn, zoomOut: ZoomOut, fit: Maximize, outline: ListTree,
  chart: ChartColumn, trophy: Trophy, timer: Timer, trash: Trash2, info: Info, alert: TriangleAlert, restore: RotateCcw,
  plug: Plug, server: Server, key: Key, target: Target, flow: Workflow, devices: MonitorSmartphone, storage: HardDrive,
  clock: Clock, check: Check, map: MapIcon, lock: Lock, pencil: Pencil, grad: GraduationCap, flame: Flame, phone: Phone, heart: Heart,
  cards: Layers, calendar: CalendarDays, todo: ListTodo, volume: Volume2, mute: VolumeX, play: Play, pause: Pause, stop: Square,
  bell: Bell, bellOff: BellOff, award: Award, trend: TrendingUp, type: Type, zap: Zap, xCircle: CircleX, listen: Headphones,
  skip: SkipForward, coffee: Coffee, refresh: RefreshCw, hourglass: Hourglass, code: Code, bug: Bug, terminal: SquareTerminal, flask: FlaskConical, cloud: Cloud, cloudOff: CloudOff, login: LogIn, logout: LogOut, user: User, shield: ShieldCheck
};

const attr = a => Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ');
const inner = node => (node || []).map(([tag, a]) => `<${tag} ${attr(a)}/>`).join('');

export function icon(name, size = 22, cls = '', stroke = 1.9) {
  return `<svg class="i ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner(NODES[name])}</svg>`;
}

// Raw SVG children of an icon, for drawing it inside another SVG (logo, illustrations).
export const iconPaths = name => inner(NODES[name]);

const ORB_STATES = { idle: 1, thinking: 1, pointing: 1, done: 1 };

export function smartyAvatarSVG({ state = 'idle', size = 36 } = {}) {
  const s = ORB_STATES[state] ? state : 'idle';
  const n = Number(size);
  const px = Number.isFinite(n) && n > 0 ? Math.round(n) : 36;
  const eyes = s === 'done'
    ? '<path class="sm-orb-eye" d="M16.5 25.5c1-1.9 3-1.9 4 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/><path class="sm-orb-eye" d="M27.5 25.5c1-1.9 3-1.9 4 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>'
    : s === 'pointing'
      ? '<circle class="sm-orb-eye" cx="19.5" cy="25" r="2.2" fill="#fff"/><circle class="sm-orb-eye" cx="30.5" cy="25" r="2.2" fill="#fff"/>'
      : '<circle class="sm-orb-eye" cx="18.5" cy="25.5" r="2.2" fill="#fff"/><circle class="sm-orb-eye" cx="29.5" cy="25.5" r="2.2" fill="#fff"/>';
  const mouth = s === 'thinking'
    ? '<path d="M20.5 31.5h7" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>'
    : s === 'done'
      ? '<path d="M18 30.5c1.8 2.8 4 4 6 4s4.2-1.2 6-4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'
      : '<path d="M19 30.8c1.4 1.9 3.1 2.8 5 2.8s3.6-.9 5-2.8" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>';
  const extra = s === 'thinking'
    ? '<g class="sm-orb-dots"><circle cx="18" cy="44" r="1.8" fill="currentColor"/><circle cx="24" cy="44" r="1.8" fill="currentColor"/><circle cx="30" cy="44" r="1.8" fill="currentColor"/></g>'
    : s === 'pointing'
      ? '<path class="sm-orb-pointer" d="M39 14l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5Z" fill="#ffd966" stroke="none"/>'
      : s === 'done'
        ? '<circle cx="37" cy="36" r="6" fill="#22B07D" stroke="#fff" stroke-width="1.8"/><path d="M34.2 36l2 2 3.8-4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
        : '';
  return `<svg class="sm-orb is-${s}" width="${px}" height="${px}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle class="sm-orb-aura" cx="24" cy="27" r="17.5" fill="rgba(77,141,255,.2)"/><circle class="sm-orb-body" cx="24" cy="27" r="14.5" fill="currentColor"/><path d="M15.5 19.5a11.5 11.5 0 0 1 11-5" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2.2" stroke-linecap="round"/><path class="sm-orb-spark" d="M24 2.5l2.2 4.6 4.6 2.2-4.6 2.2L24 16l-2.2-4.5-4.6-2.2 4.6-2.2Z" fill="#ffd966"/>${eyes}${mouth}${extra}</svg>`;
}
