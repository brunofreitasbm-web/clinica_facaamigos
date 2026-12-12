import type { FaturadoRow, GuiaAutorizadaRow } from "@/lib/bi-guias-autorizadas";
import type {
  WeekHourHeatmap,
  OnboardingFunnel,
  TeamProductivity,
  PlrTrend,
  InsurerConcentration,
} from "./data-quadros";

export type StatusDonutItem = {
  status: string;
  label: string;
  count: number;
  color: string;
  pct: number;
};

export type WeeklyVolumeItem = {
  weekLabel: string;
  count: number;
  startDate: string;
  endDate: string;
};

export type HourlyFlowItem = {
  hour: number;
  label: string;
  checkinCount: number;
  isPeak: boolean;
};

export type LiveRoomItem = {
  roomId: string;
  roomName: string;
  isEvaluationRoom: boolean;
  activePatientsCount: number;
  capacity: number;
  occupancyStatus: "livre" | "movimentada" | "lotada";
};

export type WhatsAppStatItem = {
  totalFirstAppointments: number;
  whatsappCount: number;
  whatsappPct: number;
};

export type InsurerPatientCountItem = {
  insurerId: string;
  insurerName: string;
  patientCount: number;
  percentage: number;
};

export type InsurerRevenueItem = {
  insurerId: string;
  insurerName: string;
  totalRevenue: number;
  percentage: number;
};

export type NewPatientsWeeklyItem = {
  weekLabel: string;
  newCount: number;
};

export type EvadedPatientItem = {
  id: string;
  name: string;
  status: string;
};

export type EvadedPatientsStat = {
  totalEvaded: number;
  evadedRatePct: number;
  list: EvadedPatientItem[];
};

export type RoomRankingItem = {
  roomId: string;
  roomName: string;
  isEvaluationRoom: boolean;
  capacity: number;
  totalRevenue: number;
  paidRevenue: number;
  pendingRevenue: number;
  appointmentsCount: number;
  bookedHours: number;
  occupancyPct: number;
};

export type AniversarianteItem = {
  id: string;
  name: string;
  type: "paciente" | "terapeuta";
  birthDay: number;
  birthMonth: number;
  formattedDate: string;
  age?: number;
  phone?: string | null;
};

/**
 * Leads = cadastros que ainda NÃO fizeram check-in na recepção. Só vira
 * paciente (e entra nos demais quadros) depois do primeiro check-in.
 */
export type LeadsStat = {
  /** Leads em aberto hoje (sem check-in, não evadidos), independente do período. */
  total: number;
  /** Leads com agendamento válido, aguardando o check-in. */
  scheduledNoCheckin: number;
  /** Leads sem nenhum agendamento. */
  noSchedule: number;
  /** Entrada de leads: cadastros criados no período (viraram paciente ou não). */
  newInPeriod: number;
  /** Idem, no período anterior (comparativo obrigatório do BI). */
  newInPrevPeriod: number;
};

export type BotAttendanceStat = {
  total: number;
  botOnly: number;
  botPct: number | null;
  prevBotPct: number | null;
  /** Minutos úteis entre a passagem para a equipe e a 1ª resposta. */
  humanMedianMin: number | null;
  prevHumanMedianMin: number | null;
  humanSamples: number;
  metaMin: number;
};

export type InteligenciaMetrics = {
  // Atendimentos KPIs (apenas sessões com check-in na recepção)
  totalAppointments: number;
  /** Agendamentos totais no período (com ou sem check-in), para contexto. */
  scheduledAppointments: number;
  prevMonthAppointments: number;
  growthPct: number;

  leads: LeadsStat;

  totalCobrancas: number;
  valorTotalCobrancas: number;
  valorRecebido: number;
  valorPendente: number;
  
  statusDonut: StatusDonutItem[];
  statusTotalCount: number;
  
  weeklyVolume: WeeklyVolumeItem[];
  
  pacientesAtivos: number;
  equipeCount: number;
  horasEconomizadas: number;
  horasEconomizadasPrev: number;
  botAttendance: BotAttendanceStat;
  
  hourlyFlow: HourlyFlowItem[];
  peakHourLabel: string;
  liveRooms: LiveRoomItem[];
  whatsappStat: WhatsAppStatItem;
  patientsByInsurer: InsurerPatientCountItem[];
  revenueByInsurer: InsurerRevenueItem[];
  newPatientsWeekly: NewPatientsWeeklyItem[];
  evadedPatientsStat: EvadedPatientsStat;

  aniversariantes: AniversarianteItem[];

  roomRanking: RoomRankingItem[];
  roomsTotalRevenue: number;
  roomsAvgOccupancyPct: number;

  clinicCapacity: ClinicCapacityItem[];
  roomCapacityAlerts: RoomCapacityAlert[];

  internShortageAlerts: InternShortageAlert[];
  internCoverage: InternCoverageItem[];
  internCoverageOverallPct: number;

  weekHourHeatmap: WeekHourHeatmap;
  onboardingFunnel: OnboardingFunnel;
  teamProductivity: TeamProductivity;
  plrTrend: PlrTrend;
  insurerConcentration: InsurerConcentration;
  guiasAutorizadas: GuiaAutorizadaRow[];
  faturadoPorCompetencia: FaturadoRow[];
};

export type ClinicCapacityPeriodKey = "manha" | "tarde" | "dia" | "semana" | "mes";

export type ClinicCapacityItem = {
  key: ClinicCapacityPeriodKey;
  label: string;
  bookedHours: number;
  availableHours: number;
  occupancyPct: number;
  roomsConsidered: number;
};

export type RoomCapacityAlert = {
  roomId: string;
  roomName: string;
  shift: "manha" | "tarde";
  shiftLabel: string;
  occupancyPct: number;
  bookedHours: number;
  availableHours: number;
  description: string;
};

export type InternShortageAlert = {
  specialtyId: string;
  specialtyLabel: string;
  childrenCount: number;
  internsCount: number;
  deficitPct: number;
  description: string;
};

export type InternCoverageItem = {
  specialtyId: string;
  specialtyLabel: string;
  childrenCount: number;
  internsCount: number;
  coveragePct: number;
  status: "adequada" | "atencao" | "critica" | "sem_demanda";
};
