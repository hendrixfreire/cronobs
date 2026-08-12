// ── STATE ─────────────────────────────────────────────────────────────────
const API_TOKEN = document.querySelector('meta[name="cronobs-api-token"]')?.content || '';

// Configuração de ambiente vinda do servidor. Fuso vazio = fuso do navegador.
const CONFIG = (() => {
  const raw = document.querySelector('meta[name="cronobs-config"]')?.content || '{}';
  try { return JSON.parse(raw); } catch (e) { return {}; }
})();
const DISPLAY_TZ = CONFIG.timezone || undefined;
const REFRESH_MS = Math.max(5, CONFIG.refresh_seconds || 30) * 1000;

function localeTimeZoneName() {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: DISPLAY_TZ, timeZoneName: 'short' })
      .formatToParts(new Date())
      .find(part => part.type === 'timeZoneName')?.value || '';
  } catch (e) { return ''; }
}
let allJobs = [];
let serverJobs = [];
let availableProfiles = [];      // array de objetos {id, name, description, path, ...}
let profilesLoading = false;     // estado de loading do dropdown
let profilesError = false;       // último fetch falhou
let currentStatusFilter = 'active';
let currentHealthFilter = 'all';
let currentSearch = '';
let healthSummary = null;
let attentionCollapsed = false;
try { attentionCollapsed = localStorage.getItem('cronobs-attention-collapsed') === '1'; } catch (e) {}

const FILTER_STORAGE_KEY = 'cronobs-filters-v1';
const FILTER_DEFAULTS = { status: 'active', health: 'all', search: '', profile: 'all' };
let selectedProfile = 'all';
let currentSort = 'next_run';
let currentView = 'cards';
let kanbanDimension = 'profile';
// Em telas pequenas o card completo não cabe sem rolagem excessiva; a escolha
// explícita do usuário continua tendo precedência sobre esse padrão.
let currentDensity = window.matchMedia('(max-width: 768px)').matches ? 'compact' : 'full';
try { currentDensity = localStorage.getItem('cronobs-density') || currentDensity; } catch (e) {}
let listSorts = [{ key: 'next_run', dir: 'asc' }];
let collapsedJobs = new Set();
try { collapsedJobs = new Set(JSON.parse(localStorage.getItem('cronobs-collapsed') || '[]')); } catch (e) {}
let isDark = true; // set properly on init
let refreshTimer;
let editingJob = null;
let pendingDeleteJob = null;
let pendingConfirmCallback = null;
let pendingConfirmValidate = null;
// Pilha de modais abertos: o topo controla foco, Escape e o backdrop.
const modalStack = [];
const modalReturnFocus = new Map();
let lastFetchAt = null;
let draggedListColumn = null;
let draggedKanbanJobKey = null;
const KANBAN_PENDING_STORAGE_KEY = 'cronobs-kanban-pending-v1';
let pendingKanbanEdits = loadPendingKanbanEdits();
let profileSkillsCache = new Map();
let selectedEditSkills = new Set();
let currentSkillOptions = [];
let currentSkillProfile = 'default';
let persistentIssues = new Map();
let activeJobOperations = new Map();
const FONT_MIN = 0.8;
const FONT_MAX = 1.8;
const FONT_STEP = 0.1;
let currentFontScale = 1;
try { currentFontScale = parseFloat(localStorage.getItem('cronobs-font-scale') || '1'); } catch (e) {}


// ── I18N ───────────────────────────────────────────────────────────────────
const L={
pt:{fa:"Todos",fb:"Ativos",fc:"Pausados",va:"Cards",vb:"Kanban",vc:"Lista",
td:"escuro",tl:"claro",sl:"ao vivo",bt:"Backups",pl:"Profile",ph:"Shift = multi",
vl:"Visual",kl:"Colunas",kp:"Profile",ks:"Status",kd:"Entrega",ka:"Agente",
ol:"Ordenar",on:"Próximo",ou:"Último",oo:"Nome",
dl:"Densidade",df:"Completo",dc:"Compacto",
st:"Total",sa:"Ativos",sp:"Pausados",se:"Execuções",sr:"Profiles",
et:"Nenhum job encontrado",es:"Ajuste os filtros ou crie um cron job via chat.",
ca:"ATIVO",cp:"PAUSADO",ce:"exec.",cs:"Schedule",cn0:"Próximo",cu:"Último",
csk:"Skills",cl0:"LLM",ct:"Tools & Runtime",
ce0:"Editar",ce1:"Pausar",ce2:"Ativar",ce3:"Rodar",
ce4:"Duplicar",ce5:"Mover",ce6:"Excluir",co:"✓ OK",cr:"✗ ERRO",cn:"—",
cna:"no-agent",csc:"script",cch:"encadeado",cco:"Fechar/abrir card",
tp:"Job pausado",tr:"Job ativado",td0:"Job excluído com backup",tr0:"Job enviado para execução",
tk:"Kanban salvo",tb:"Backup restaurado",tn:"Sem alterações para salvar",tc:"Exclusão cancelada",
tkan:"Salvar edição",tkanr:"Revisar",tkand:"Descartar",tkanp:"alterações pendentes",tcnf:"Cancelar",
trun:"Job enviado para execução",trunf:"Falha ao rodar:",
fl:"Fonte ",ppt:"Prompt completo",lo:"Carregando...",at:"atualizado",
me:"Editar job",meb:"Fechar",mev:"Salvar alteração",mep:"Preview diff",
mr:"Backups & rollback",mrr:"Atualizar lista",mrs:"Restaurar",
mct:"Confirmar ação",mco:"Confirmar",mdt:"Confirmar exclusão",
msn:"Nenhuma skill selecionada",msl:"Carregando skills...",
msf:"filtrar skills disponíveis...",msc:"Limpar",msx:"Fechar",
msnf:"Nenhuma skill encontrada para este filtro.",
lj:"Job",ls:"Status",le:"Exec.",lu:"Último",le0:"Entrega",lag:"Agente",
mno:"Rodar como no-agent",mdn:"Nome",msc0:"Schedule",mpr:"Prompt",
mde:"Entrega",msc1:"Script",msk:"Skills",mt:"Toolsets",mm:"Modelo",
mp:"Provider",mb:"Base URL",mc:"Contexto de outros jobs",
md:"Diff / validação",
mrb:"Backups & rollback",mrs0:"Restaura o jobs.json inteiro de um profile",
mlb:"Carregando backups...",mnb:"Nenhum backup encontrado para este profile.",
mda:"Backup será criado antes da exclusão. Você pode restaurar depois via",
ta:"Rodar este job agora?",tb0:"Isso pode consumir créditos/tokens e enviar mensagem no canal configurado.",
tc0:"Duplicar este job?",td1:"A cópia será criada pausada e com histórico zerado.",
te:"Mover este job de",tf:"?",tg:"Backups serão criados nos dois profiles.",
th:"Restaurar",ti:"no profile",tj:"O jobs.json atual será salvo como backup antes.",
tk0:"Digite RESTAURAR para confirmar rollback do profile inteiro.",
tm:"Destino igual ao profile atual",ts0:"Salvar alterações neste cron job?",
ts1:"Um backup será criado antes.",
hh:"Saúde",ha:"Requer atenção",hok:"Saudáveis",herr:"Com erro",hov:"Atrasados",
hnx:"Sem próxima execução",hnv:"Nunca rodou",hde:"Falha de entrega",hru:"Falha de execução",
hpn:"Jobs que requerem atenção",hne:"Nenhum job requer atenção agora.",
hsr:"origem",htc:"mensagem truncada",hnr:"Nenhum resultado para este filtro.",
hgo:"Ver job",hsh:"Mostrar",hhd:"Ocultar",hatr:"atrasado há",
dsp:"Dispensar",dsps:"Dispensando...",dsok:"Job dispensado do painel de atenção.",dser:"Não foi possível dispensar o job.",
qs:"Buscar jobs",qp:"Buscar nome, prompt, skill, entrega",qc:"Limpar busca",qr:"Limpar filtros",qh:"barra / para buscar",
nbs:"Próximo",nbo:"Atrasado",nbr:"Executando",nbn:"Sem agendamento",
nbne:"Nenhum job ativo agendado",nbg:"Abrir este job",tnow:"agora mesmo",rle:"erro de conexão",
mtp:"Profile de destino",mcn:"Nome da cópia",tcop:"cópia",tdup:"Job duplicado",tmov:"Job movido para",
vreq:"Campo obrigatório",vnop:"Nenhum outro profile disponível",vtype:"Digite exatamente",trh:"Substitui o jobs.json inteiro do profile.",
msav:"Salvando...",mrun:"Enviando...",mmore:"Mais ações",tkant:"Alterações do Kanban",flt:"Filtros",sts:"Status",kcol:"Colunas",prf:"Preferências",prl:"Idioma",prt:"Tema",prfn:"Fonte",
ejnf:"Job não encontrado",epers:"Não foi possível persistir as alterações pendentes",
egone:"O job não existe mais no estado atual do servidor.",econf:"alteração(ões) pendente(s) em conflito com o servidor",
edup:"já possui alteração pendente em",epend1:"alteração pendente",epend:"alterações pendentes",
ecnf:"Conflito",ediscq:"Descartar as alterações pendentes?",edisc:"Alterações pendentes descartadas",
ehttp:"Erro HTTP",eunk:"falha desconhecida",esync:"Alteração salva, mas o scheduler não sincronizou completamente",
eprof:"Falha ao carregar profiles",efiles:"Alguns arquivos de jobs não puderam ser carregados",
ejobs:"Falha ao atualizar os jobs",eadm:"Falha na operação administrativa",eskill:"Erro ao carregar skills",
erunok:"Job executado com sucesso",erunf:"Falha ao executar o job",etrack:"Falha ao acompanhar a execução",
equeue:"Job enviado para a fila de execução",ebatch:"Lote parcial",enapp:"Não aplicada",eapp:"Aplicada",tprv:"Preview gerado",tsav:"Salvo. Backup:",
plo:"Carregando profiles...",pev:"Nenhum profile encontrado",pup:"Atualizando...","js":"jobs","ec":"Rollback cancelado","sc":"Sem alterações."},
en:{fa:"All",fb:"Active",fc:"Paused",va:"Cards",vb:"Kanban",vc:"List",
td:"dark",tl:"light",sl:"live",bt:"Backups",pl:"Profile",ph:"Shift = multi",
vl:"View",kl:"Columns",kp:"Profile",ks:"Status",kd:"Delivery",ka:"Agent",
ol:"Sort",on:"Next",ou:"Last",oo:"Name",
dl:"Density",df:"Full",dc:"Compact",
st:"Total",sa:"Active",sp:"Paused",se:"Executions",sr:"Profiles",
et:"No jobs found",es:"Adjust filters or create a cron job via chat.",
ca:"ACTIVE",cp:"PAUSED",ce:"exec.",cs:"Schedule",cn0:"Next",cu:"Last",
csk:"Skills",cl0:"LLM",ct:"Tools & Runtime",
ce0:"Edit",ce1:"Pause",ce2:"Resume",ce3:"Run",
ce4:"Duplicate",ce5:"Move",ce6:"Delete",co:"✓ OK",cr:"✗ ERROR",cn:"—",
cna:"no-agent",csc:"script",cch:"chained",cco:"Toggle card",
tp:"Job paused",tr:"Job resumed",td0:"Job deleted with backup",tr0:"Job sent for execution",
tk:"Kanban saved",tb:"Backup restored",tn:"No changes to save",tc:"Deletion cancelled",
tkan:"Save edit",tkanr:"Review",tkand:"Discard",tkanp:"pending changes",tcnf:"Cancel",
trun:"Job sent for execution",trunf:"Failed to run:",
fl:"Font ",ppt:"Full prompt",lo:"Loading...",at:"updated",
me:"Edit job",meb:"Close",mev:"Save change",mep:"Preview diff",
mr:"Backups & rollback",mrr:"Refresh list",mrs:"Restore",
mct:"Confirm action",mco:"Confirm",mdt:"Confirm deletion",
msn:"No skills selected",msl:"Loading skills...",
msf:"filter available skills...",msc:"Clear",msx:"Close",
msnf:"No skills found for this filter.",
lj:"Job",ls:"Status",le:"Exec.",lu:"Last",le0:"Delivery",lag:"Agent",
mno:"Run as no-agent",mdn:"Name",msc0:"Schedule",mpr:"Prompt",
mde:"Delivery",msc1:"Script",msk:"Skills",mt:"Toolsets",mm:"Model",
mp:"Provider",mb:"Base URL",mc:"Context from other jobs",
md:"Diff / validation",
mrb:"Backups & rollback",mrs0:"Restores the entire profile jobs.json",
mlb:"Loading backups...",mnb:"No backups found for this profile.",
mda:"A backup will be created before deletion. You can restore via",
ta:"Run this job now?",tb0:"This may consume credits/tokens and send a message to the configured channel.",
tc0:"Duplicate this job?",td1:"The copy will be created paused with reset history.",
te:"Move this job from",tf:"?",tg:"Backups will be created in both profiles.",
th:"Restore",ti:"on profile",tj:"The current jobs.json will be saved as backup first.",
tk0:"Type RESTORE to confirm rollback of the entire profile.",
tm:"Destination is the same as the current profile",ts0:"Save changes to this cron job?",
ts1:"A backup will be created first.",
hh:"Health",ha:"Needs attention",hok:"Healthy",herr:"Failing",hov:"Overdue",
hnx:"No next run",hnv:"Never ran",hde:"Delivery failure",hru:"Run failure",
hpn:"Jobs that need attention",hne:"No job needs attention right now.",
hsr:"source",htc:"message truncated",hnr:"No results for this filter.",
hgo:"View job",hsh:"Show",hhd:"Hide",hatr:"overdue by",
dsp:"Dismiss",dsps:"Dismissing...",dsok:"Job dismissed from the attention panel.",dser:"Could not dismiss the job.",
qs:"Search jobs",qp:"Search name, prompt, skill, delivery",qc:"Clear search",qr:"Clear filters",qh:"press / to search",
nbs:"Next",nbo:"Overdue",nbr:"Running",nbn:"Not scheduled",
nbne:"No active job scheduled",nbg:"Open this job",tnow:"just now",rle:"connection error",
mtp:"Target profile",mcn:"Copy name",tcop:"copy",tdup:"Job duplicated",tmov:"Job moved to",
vreq:"Required field",vnop:"No other profile available",vtype:"Type exactly",trh:"Replaces the whole jobs.json of the profile.",
msav:"Saving...",mrun:"Sending...",mmore:"More actions",tkant:"Kanban changes",flt:"Filters",sts:"Status",kcol:"Columns",prf:"Preferences",prl:"Language",prt:"Theme",prfn:"Font",
ejnf:"Job not found",epers:"Could not persist pending changes",
egone:"The job no longer exists in the current server state.",econf:"pending change(s) conflicting with the server",
edup:"already has a pending change on",epend1:"pending change",epend:"pending changes",
ecnf:"Conflict",ediscq:"Discard the pending changes?",edisc:"Pending changes discarded",
ehttp:"HTTP error",eunk:"unknown failure",esync:"Change saved, but the scheduler did not fully sync",
eprof:"Failed to load profiles",efiles:"Some job files could not be loaded",
ejobs:"Failed to refresh jobs",eadm:"Administrative operation failed",eskill:"Failed to load skills",
erunok:"Job ran successfully",erunf:"Job execution failed",etrack:"Failed to track the run",
equeue:"Job queued for execution",ebatch:"Partial batch",enapp:"Not applied",eapp:"Applied",tprv:"Preview generated",tsav:"Saved. Backup:",
plo:"Loading profiles...",pev:"No profiles found",pup:"Refreshing...","js":"jobs","ec":"Rollback cancelled","sc":"No changes."},
es:{fa:"Todos",fb:"Activos",fc:"Pausados",va:"Tarjetas",vb:"Kanban",vc:"Lista",
td:"oscuro",tl:"claro",sl:"en vivo",bt:"Copias",pl:"Perfil",ph:"Shift = multi",
vl:"Vista",kl:"Columnas",kp:"Perfil",ks:"Estado",kd:"Entrega",ka:"Agente",
ol:"Ordenar",on:"Próximo",ou:"Último",oo:"Nombre",
dl:"Densidad",df:"Completo",dc:"Compacto",
st:"Total",sa:"Activos",sp:"Pausados",se:"Ejecuciones",sr:"Perfiles",
et:"Sin trabajos",es:"Ajusta filtros o crea un cron job desde el chat.",
ca:"ACTIVO",cp:"PAUSADO",ce:"ejec.",cs:"Programación",cn0:"Próximo",cu:"Último",
csk:"Habilidades",cl0:"LLM",ct:"Herramientas",
ce0:"Editar",ce1:"Pausar",ce2:"Activar",ce3:"Ejecutar",
ce4:"Duplicar",ce5:"Mover",ce6:"Eliminar",co:"✓ OK",cr:"✗ ERROR",cn:"—",
cna:"sin-agente",csc:"script",cch:"encadenado",cco:"Abrir/cerrar",
tp:"Pausado",tr:"Activado",td0:"Eliminado con copia",tr0:"Enviado a ejecución",
tk:"Kanban guardado",tb:"Copia restaurada",tn:"Sin cambios",tc:"Eliminación cancelada",
tkan:"Guardar edición",tkanr:"Revisar",tkand:"Descartar",tkanp:"cambios pendientes",tcnf:"Cancelar",
trun:"Enviado a ejecución",trunf:"Error al ejecutar:",
fl:"Fuente ",ppt:"Instrucción completa",lo:"Cargando...",at:"actualizado",
me:"Editar trabajo",meb:"Cerrar",mev:"Guardar cambio",mep:"Vista previa",
mr:"Copias y restauración",mrr:"Actualizar lista",mrs:"Restaurar",
mct:"Confirmar acción",mco:"Confirmar",mdt:"Confirmar eliminación",
msn:"Sin habilidades",msl:"Cargando habilidades...",
msf:"filtrar habilidades...",msc:"Limpiar",msx:"Cerrar",
msnf:"Sin habilidades para este filtro.",
lj:"Trabajo",ls:"Estado",le:"Ejec.",lu:"Último",le0:"Entrega",lag:"Agente",
mno:"Ejecutar sin agente",mdn:"Nombre",msc0:"Programación",mpr:"Instrucción",
mde:"Entrega",msc1:"Script",msk:"Habilidades",mt:"Herramientas",mm:"Modelo",
mp:"Proveedor",mb:"URL base",mc:"Contexto de otros trabajos",
md:"Diff / validación",
mrb:"Copias y restauración",mrs0:"Restaura el jobs.json del perfil completo",
mlb:"Cargando copias...",mnb:"Sin copias para este perfil.",
mda:"Se creará una copia antes de eliminar. Puedes restaurar desde",
ta:"¿Ejecutar ahora?",tb0:"Puede consumir créditos/tokens y enviar mensaje al canal.",
tc0:"¿Duplicar?",td1:"Copia pausada con historial reiniciado.",
te:"Mover de",tf:"?",tg:"Copias en ambos perfiles.",
th:"Restaurar",ti:"en perfil",tj:"El jobs.json actual se guardará como copia.",
tk0:"Escribe RESTAURAR para confirmar.",
tm:"Mismo perfil de destino",ts0:"¿Guardar cambios?",
ts1:"Se creará una copia de seguridad.",
hh:"Salud",ha:"Requiere atención",hok:"Saludables",herr:"Con error",hov:"Atrasados",
hnx:"Sin próxima ejecución",hnv:"Nunca ejecutado",hde:"Fallo de entrega",hru:"Fallo de ejecución",
hpn:"Trabajos que requieren atención",hne:"Ningún trabajo requiere atención ahora.",
hsr:"origen",htc:"mensaje truncado",hnr:"Sin resultados para este filtro.",
hgo:"Ver trabajo",hsh:"Mostrar",hhd:"Ocultar",hatr:"atrasado hace",
dsp:"Descartar",dsps:"Descartando...",dsok:"Trabajo descartado del panel de atención.",dser:"No se pudo descartar el trabajo.",
qs:"Buscar trabajos",qp:"Buscar nombre, prompt, skill, entrega",qc:"Limpiar búsqueda",qr:"Limpiar filtros",qh:"pulsa / para buscar",
nbs:"Próximo",nbo:"Atrasado",nbr:"Ejecutando",nbn:"Sin programación",
nbne:"Ningún trabajo activo programado",nbg:"Abrir este trabajo",tnow:"ahora mismo",rle:"error de conexión",
mtp:"Perfil de destino",mcn:"Nombre de la copia",tcop:"copia",tdup:"Trabajo duplicado",tmov:"Trabajo movido a",
vreq:"Campo obligatorio",vnop:"No hay otro perfil disponible",vtype:"Escribe exactamente",trh:"Reemplaza todo el jobs.json del perfil.",
msav:"Guardando...",mrun:"Enviando...",mmore:"Más acciones",tkant:"Cambios del Kanban",flt:"Filtros",sts:"Estado",kcol:"Columnas",prf:"Preferencias",prl:"Idioma",prt:"Tema",prfn:"Fuente",
ejnf:"Trabajo no encontrado",epers:"No se pudieron guardar los cambios pendientes",
egone:"El trabajo ya no existe en el estado actual del servidor.",econf:"cambio(s) pendiente(s) en conflicto con el servidor",
edup:"ya tiene un cambio pendiente en",epend1:"cambio pendiente",epend:"cambios pendientes",
ecnf:"Conflicto",ediscq:"¿Descartar los cambios pendientes?",edisc:"Cambios pendientes descartados",
ehttp:"Error HTTP",eunk:"fallo desconocido",esync:"Cambio guardado, pero el planificador no sincronizó del todo",
eprof:"Error al cargar perfiles",efiles:"Algunos archivos de trabajos no se pudieron cargar",
ejobs:"Error al actualizar los trabajos",eadm:"Falló la operación administrativa",eskill:"Error al cargar skills",
erunok:"Trabajo ejecutado con éxito",erunf:"Falló la ejecución del trabajo",etrack:"Error al seguir la ejecución",
equeue:"Trabajo enviado a la cola",ebatch:"Lote parcial",enapp:"No aplicada",eapp:"Aplicada",tprv:"Vista previa generada",tsav:"Guardado. Backup:",
plo:"Cargando perfiles...",pev:"No se encontraron perfiles",pup:"Actualizando...","js":"trabajos","ec":"Restauración cancelada","sc":"Sin cambios."},
fr:{fa:"Tous",fb:"Actifs",fc:"En pause",va:"Cartes",vb:"Kanban",vc:"Liste",
td:"sombre",tl:"clair",sl:"en direct",bt:"Sauvegardes",pl:"Profil",ph:"Shift = multi",
vl:"Vue",kl:"Colonnes",kp:"Profil",ks:"Statut",kd:"Livraison",ka:"Agent",
ol:"Trier",on:"Prochain",ou:"Dernier",oo:"Nom",
dl:"Densité",df:"Complet",dc:"Compact",
st:"Total",sa:"Actifs",sp:"En pause",se:"Exécutions",sr:"Profils",
et:"Aucune tâche",es:"Ajustez les filtres ou créez une tâche.",
ca:"ACTIF",cp:"EN PAUSE",ce:"exéc.",cs:"Planification",cn0:"Prochain",cu:"Dernier",
csk:"Compétences",cl0:"LLM",ct:"Outils",
ce0:"Modifier",ce1:"Pause",ce2:"Activer",ce3:"Exécuter",
ce4:"Dupliquer",ce5:"Déplacer",ce6:"Supprimer",co:"✓ OK",cr:"✗ ERREUR",cn:"—",
cna:"sans-agent",csc:"script",cch:"chaîné",cco:"Basculer",
tp:"En pause",tr:"Activé",td0:"Supprimé avec sauvegarde",tr0:"Envoyé pour exécution",
tk:"Kanban enregistré",tb:"Sauvegarde restaurée",tn:"Aucun changement",tc:"Suppression annulée",
tkan:"Enregistrer",tkanr:"Réviser",tkand:"Annuler les changements",tkanp:"modifications",tcnf:"Annuler",
trun:"Envoyé pour exécution",trunf:"Échec:",
fl:"Police ",ppt:"Instruction complète",lo:"Chargement...",at:"actualisé",
me:"Modifier la tâche",meb:"Fermer",mev:"Enregistrer",mep:"Aperçu",
mr:"Sauvegardes",mrr:"Actualiser",mrs:"Restaurer",
mct:"Confirmer",mco:"Confirmer",mdt:"Confirmer suppression",
msn:"Aucune compétence",msl:"Chargement...",
msf:"filtrer compétences...",msc:"Effacer",msx:"Fermer",
msnf:"Aucune compétence trouvée.",
lj:"Tâche",ls:"Statut",le:"Exéc.",lu:"Dernier",le0:"Livraison",lag:"Agent",
mno:"Exécuter sans agent",mdn:"Nom",msc0:"Planification",mpr:"Instruction",
mde:"Livraison",msc1:"Script",msk:"Compétences",mt:"Outils",mm:"Modèle",
mp:"Fournisseur",mb:"URL de base",mc:"Contexte",
md:"Diff / validation",
mrb:"Sauvegardes",mrs0:"Restaure le jobs.json du profil entier",
mlb:"Chargement...",mnb:"Aucune sauvegarde trouvée.",
mda:"Une sauvegarde sera créée avant suppression. Restauration via",
ta:"Exécuter maintenant?",tb0:"Peut consommer des crédits et envoyer un message.",
tc0:"Dupliquer?",td1:"Copie en pause avec historique réinitialisé.",
te:"Déplacer de",tf:"?",tg:"Sauvegardes dans les deux profils.",
th:"Restaurer",ti:"sur le profil",tj:"Le jobs.json actuel sera sauvegardé.",
tk0:"Tapez RESTAURER pour confirmer.",
tm:"Même profil de destination",ts0:"Enregistrer les modifications?",
ts1:"Une sauvegarde sera créée.",
hh:"Santé",ha:"Nécessite attention",hok:"En bonne santé",herr:"En erreur",hov:"En retard",
hnx:"Aucune exécution prévue",hnv:"Jamais exécuté",hde:"Échec de livraison",hru:"Échec d'exécution",
hpn:"Tâches nécessitant une attention",hne:"Aucune tâche ne nécessite d'attention.",
hsr:"origine",htc:"message tronqué",hnr:"Aucun résultat pour ce filtre.",
hgo:"Voir la tâche",hsh:"Afficher",hhd:"Masquer",hatr:"en retard de",
dsp:"Rejeter",dsps:"Rejet en cours...",dsok:"Tâche rejetée du panneau d'attention.",dser:"Impossible de rejeter la tâche.",
qs:"Rechercher des tâches",qp:"Rechercher nom, prompt, skill, livraison",qc:"Effacer la recherche",qr:"Réinitialiser les filtres",qh:"appuyez sur / pour rechercher",
nbs:"Prochain",nbo:"En retard",nbr:"En cours",nbn:"Non planifié",
nbne:"Aucune tâche active planifiée",nbg:"Ouvrir cette tâche",tnow:"à l'instant",rle:"erreur de connexion",
mtp:"Profil cible",mcn:"Nom de la copie",tcop:"copie",tdup:"Tâche dupliquée",tmov:"Tâche déplacée vers",
vreq:"Champ obligatoire",vnop:"Aucun autre profil disponible",vtype:"Saisissez exactement",trh:"Remplace tout le jobs.json du profil.",
msav:"Enregistrement...",mrun:"Envoi...",mmore:"Plus d'actions",tkant:"Modifications du Kanban",flt:"Filtres",sts:"Statut",kcol:"Colonnes",prf:"Préférences",prl:"Langue",prt:"Thème",prfn:"Police",
ejnf:"Tâche introuvable",epers:"Impossible d'enregistrer les modifications en attente",
egone:"La tâche n'existe plus dans l'état actuel du serveur.",econf:"modification(s) en attente en conflit avec le serveur",
edup:"a déjà une modification en attente sur",epend1:"modification en attente",epend:"modifications en attente",
ecnf:"Conflit",ediscq:"Abandonner les modifications en attente ?",edisc:"Modifications en attente abandonnées",
ehttp:"Erreur HTTP",eunk:"échec inconnu",esync:"Modification enregistrée, mais le planificateur n'a pas tout synchronisé",
eprof:"Échec du chargement des profils",efiles:"Certains fichiers de tâches n'ont pas pu être chargés",
ejobs:"Échec de la mise à jour des tâches",eadm:"Échec de l'opération administrative",eskill:"Échec du chargement des skills",
erunok:"Tâche exécutée avec succès",erunf:"Échec de l'exécution de la tâche",etrack:"Échec du suivi de l'exécution",
equeue:"Tâche mise en file d'exécution",ebatch:"Lot partiel",enapp:"Non appliquée",eapp:"Appliquée",tprv:"Aperçu généré",tsav:"Enregistré. Sauvegarde :",
plo:"Chargement des profils...",pev:"Aucun profil trouvé",pup:"Mise à jour...","js":"tâches","ec":"Restauration annulée","sc":"Aucun changement."},
zh:{fa:"全部",fb:"活跃",fc:"暂停",va:"卡片",vb:"看板",vc:"列表",
td:"暗色",tl:"亮色",sl:"实时",bt:"备份",pl:"配置文件",ph:"Shift = 多选",
vl:"视图",kl:"列",kp:"配置文件",ks:"状态",kd:"交付",ka:"代理",
ol:"排序",on:"下一个",ou:"上一个",oo:"名称",
dl:"密度",df:"完整",dc:"紧凑",
st:"总计",sa:"活跃",sp:"暂停",se:"执行",sr:"配置文件",
et:"无任务",es:"调整过滤器或创建 cron 任务。",
ca:"活跃",cp:"暂停",ce:"执行",cs:"计划",cn0:"下一个",cu:"上一个",
csk:"技能",cl0:"LLM",ct:"工具",
ce0:"编辑",ce1:"暂停",ce2:"恢复",ce3:"运行",
ce4:"复制",ce5:"移动",ce6:"删除",co:"✓ 成功",cr:"✗ 错误",cn:"—",
cna:"无代理",csc:"脚本",cch:"链式",cco:"切换卡片",
tp:"已暂停",tr:"已恢复",td0:"已删除（有备份）",tr0:"已发送执行",
tk:"看板已保存",tb:"备份已恢复",tn:"无更改",tc:"删除已取消",
tkan:"保存编辑",tkanr:"检查",tkand:"放弃",tkanp:"待处理更改",tcnf:"取消",
trun:"已发送执行",trunf:"运行失败:",
fl:"字体 ",ppt:"完整指令",lo:"加载中...",at:"已更新",
me:"编辑任务",meb:"关闭",mev:"保存更改",mep:"预览差异",
mr:"备份与回滚",mrr:"刷新列表",mrs:"恢复",
mct:"确认操作",mco:"确认",mdt:"确认删除",
msn:"未选择技能",msl:"加载技能中...",
msf:"筛选可用技能...",msc:"清除",msx:"关闭",
msnf:"未找到匹配技能。",
lj:"任务",ls:"状态",le:"执行",lu:"上一个",le0:"交付",lag:"代理",
mno:"无代理运行",mdn:"名称",msc0:"计划",mpr:"指令",
mde:"交付",msc1:"脚本",msk:"技能",mt:"工具集",mm:"模型",
mp:"提供商",mb:"基础URL",mc:"其他任务的上下文",
md:"差异 / 验证",
mrb:"备份与回滚",mrs0:"恢复整个配置文件的 jobs.json",
mlb:"加载备份中...",mnb:"未找到此配置文件的备份。",
mda:"删除前将创建备份。可通过以下方式恢复:",
ta:"立即运行?",tb0:"可能消耗积分/令牌并发送消息到配置的频道。",
tc0:"复制?",td1:"将以暂停状态创建副本，历史记录已重置。",
te:"移动自",tf:"?",tg:"将在两个配置文件中创建备份。",
th:"恢复",ti:"在配置文件中",tj:"当前 jobs.json 将先保存为备份。",
tk0:"输入 RESTAURAR 确认回滚。",
tm:"目标与当前配置文件相同",ts0:"保存更改?",
ts1:"将首先创建备份。",
hh:"健康度",ha:"需要处理",hok:"正常",herr:"出错",hov:"已逾期",
hnx:"无下次运行",hnv:"从未运行",hde:"投递失败",hru:"执行失败",
hpn:"需要处理的任务",hne:"当前没有需要处理的任务。",
hsr:"来源",htc:"消息已截断",hnr:"该筛选没有结果。",
hgo:"查看任务",hsh:"显示",hhd:"隐藏",hatr:"逾期",
dsp:"忽略",dsps:"正在忽略...",dsok:"任务已从关注面板中移除。",dser:"无法忽略该任务。",
qs:"搜索任务",qp:"搜索名称、提示词、技能、投递",qc:"清除搜索",qr:"清除筛选",qh:"按 / 搜索",
nbs:"下一个",nbo:"已逾期",nbr:"运行中",nbn:"未排程",
nbne:"没有已排程的启用任务",nbg:"打开此任务",tnow:"刚刚",rle:"连接错误",
mtp:"目标配置",mcn:"副本名称",tcop:"副本",tdup:"任务已复制",tmov:"任务已移至",
vreq:"必填字段",vnop:"没有其他可用配置",vtype:"请准确输入",trh:"将替换该配置的整个 jobs.json。",
msav:"保存中...",mrun:"发送中...",mmore:"更多操作",tkant:"看板变更",flt:"筛选",sts:"状态",kcol:"列",prf:"偏好设置",prl:"语言",prt:"主题",prfn:"字体",
ejnf:"未找到任务",epers:"无法保存待处理的更改",
egone:"该任务在当前服务器状态中已不存在。",econf:"项待处理更改与服务器冲突",
edup:"已有一项待处理更改：",epend1:"项待处理更改",epend:"项待处理更改",
ecnf:"冲突",ediscq:"放弃待处理的更改？",edisc:"已放弃待处理的更改",
ehttp:"HTTP 错误",eunk:"未知故障",esync:"更改已保存，但调度器未完全同步",
eprof:"加载配置失败",efiles:"部分任务文件无法加载",
ejobs:"刷新任务失败",eadm:"管理操作失败",eskill:"加载技能失败",
erunok:"任务执行成功",erunf:"任务执行失败",etrack:"跟踪执行失败",
equeue:"任务已加入执行队列",ebatch:"部分批次",enapp:"未应用",eapp:"已应用",tprv:"已生成预览",tsav:"已保存。备份：",
plo:"正在加载配置...",pev:"未找到配置",pup:"更新中...","js":"任务","ec":"回滚已取消","sc":"无更改。"},
ja:{fa:"すべて",fb:"アクティブ",fc:"停止",va:"カード",vb:"かんばん",vc:"リスト",
td:"ダーク",tl:"ライト",sl:"ライブ",bt:"バックアップ",pl:"プロファイル",ph:"Shift = 複数",
vl:"表示",kl:"列",kp:"プロファイル",ks:"ステータス",kd:"配信",ka:"エージェント",
ol:"並び替え",on:"次回",ou:"前回",oo:"名前",
dl:"密度",df:"完全",dc:"コンパクト",
st:"合計",sa:"アクティブ",sp:"停止中",se:"実行",sr:"プロファイル",
et:"ジョブなし",es:"フィルター調整またはチャットで作成。",
ca:"有効",cp:"停止",ce:"実行",cs:"スケジュール",cn0:"次回",cu:"前回",
csk:"スキル",cl0:"LLM",ct:"ツール",
ce0:"編集",ce1:"停止",ce2:"再開",ce3:"実行",
ce4:"複製",ce5:"移動",ce6:"削除",co:"✓ 成功",cr:"✗ エラー",cn:"—",
cna:"エージェントなし",csc:"スクリプト",cch:"連鎖",cco:"カード切替",
tp:"停止済",tr:"再開済",td0:"削除済（バックアップあり）",tr0:"実行送信済",
tk:"かんばん保存済",tb:"バックアップ復元済",tn:"変更なし",tc:"削除中止",
tkan:"保存",tkanr:"確認",tkand:"破棄",tkanp:"保留中の変更",tcnf:"キャンセル",
trun:"実行送信済",trunf:"実行失敗:",
fl:"フォント ",ppt:"完全な指示",lo:"読み込み中...",at:"更新済",
me:"ジョブ編集",meb:"閉じる",mev:"保存",mep:"差分プレビュー",
mr:"バックアップ",mrr:"更新",mrs:"復元",
mct:"操作確認",mco:"確認",mdt:"削除確認",
msn:"スキル未選択",msl:"読み込み中...",
msf:"スキル絞り込み...",msc:"クリア",msx:"閉じる",
msnf:"該当スキルなし。",
lj:"ジョブ",ls:"状態",le:"実行",lu:"前回",le0:"配信",lag:"エージェント",
mno:"エージェントなしで実行",mdn:"名前",msc0:"スケジュール",mpr:"指示",
mde:"配信",msc1:"スクリプト",msk:"スキル",mt:"ツールセット",mm:"モデル",
mp:"プロバイダ",mb:"ベースURL",mc:"他のジョブのコンテキスト",
md:"差分 / 検証",
mrb:"バックアップ",mrs0:"プロファイル全体の jobs.json を復元",
mlb:"読み込み中...",mnb:"バックアップが見つかりません。",
mda:"削除前にバックアップが作成されます。復元方法:",
ta:"今すぐ実行?",tb0:"クレジット/トークンを消費し、設定チャンネルにメッセージを送信する可能性があります。",
tc0:"複製?",td1:"履歴をリセットして停止状態でコピーを作成します。",
te:"移動元",tf:"?",tg:"両方のプロファイルにバックアップが作成されます。",
th:"復元",ti:"プロファイルに",tj:"現在の jobs.json が先に保存されます。",
tk0:"RESTAURAR と入力して確認。",
tm:"移動先が現在のプロファイルと同じです",ts0:"変更を保存?",
ts1:"最初にバックアップが作成されます。",
hh:"稼働状況",ha:"要対応",hok:"正常",herr:"エラーあり",hov:"遅延",
hnx:"次回実行なし",hnv:"未実行",hde:"配信失敗",hru:"実行失敗",
hpn:"対応が必要なジョブ",hne:"対応が必要なジョブはありません。",
hsr:"発生元",htc:"メッセージを省略しました",hnr:"このフィルタでは結果がありません。",
hgo:"ジョブを表示",hsh:"表示",hhd:"非表示",hatr:"遅延",
dsp:"閉じる",dsps:"閉じしています...",dsok:"対応パネルからジョブを閉じました。",dser:"ジョブを閉じできませんでした。",
qs:"ジョブを検索",qp:"名前、プロンプト、スキル、配信を検索",qc:"検索をクリア",qr:"フィルタをクリア",qh:"/ キーで検索",
nbs:"次回",nbo:"遅延",nbr:"実行中",nbn:"予定なし",
nbne:"予定されている有効なジョブはありません",nbg:"このジョブを開く",tnow:"たった今",rle:"接続エラー",
mtp:"移動先プロファイル",mcn:"コピー名",tcop:"コピー",tdup:"ジョブを複製しました",tmov:"ジョブの移動先",
vreq:"必須項目です",vnop:"他のプロファイルがありません",vtype:"正確に入力してください",trh:"プロファイルの jobs.json 全体を置き換えます。",
msav:"保存中...",mrun:"送信中...",mmore:"その他の操作",tkant:"カンバンの変更",flt:"フィルタ",sts:"ステータス",kcol:"列",prf:"設定",prl:"言語",prt:"テーマ",prfn:"フォント",
ejnf:"ジョブが見つかりません",epers:"保留中の変更を保存できませんでした",
egone:"このジョブは現在のサーバー状態に存在しません。",econf:"件の保留中の変更がサーバーと競合しています",
edup:"には既に保留中の変更があります:",epend1:"件の保留中の変更",epend:"件の保留中の変更",
ecnf:"競合",ediscq:"保留中の変更を破棄しますか？",edisc:"保留中の変更を破棄しました",
ehttp:"HTTP エラー",eunk:"不明な失敗",esync:"変更は保存されましたが、スケジューラが完全に同期していません",
eprof:"プロファイルの読み込みに失敗しました",efiles:"一部のジョブファイルを読み込めませんでした",
ejobs:"ジョブの更新に失敗しました",eadm:"管理操作に失敗しました",eskill:"スキルの読み込みに失敗しました",
erunok:"ジョブが正常に実行されました",erunf:"ジョブの実行に失敗しました",etrack:"実行の追跡に失敗しました",
equeue:"ジョブを実行キューに追加しました",ebatch:"部分的なバッチ",enapp:"未適用",eapp:"適用済み",tprv:"プレビューを生成しました",tsav:"保存しました。バックアップ:",
plo:"プロファイルを読み込み中...",pev:"プロファイルが見つかりません",pup:"更新中...","js":"ジョブ","ec":"ロールバック中止","sc":"変更なし。"},
ru:{fa:"Все",fb:"Активные",fc:"Пауза",va:"Карточки",vb:"Канбан",vc:"Список",
td:"тёмная",tl:"светлая",sl:"онлайн",bt:"Бэкапы",pl:"Профиль",ph:"Shift = мульти",
vl:"Вид",kl:"Колонки",kp:"Профиль",ks:"Статус",kd:"Доставка",ka:"Агент",
ol:"Сорт.",on:"След.",ou:"Посл.",oo:"Имя",
dl:"Плотность",df:"Полная",dc:"Компактная",
st:"Всего",sa:"Активные",sp:"Пауза",se:"Запуски",sr:"Профили",
et:"Нет задач",es:"Настройте фильтры или создайте задачу.",
ca:"АКТИВНА",cp:"ПАУЗА",ce:"зап.",cs:"Расписание",cn0:"След.",cu:"Посл.",
csk:"Навыки",cl0:"LLM",ct:"Инструменты",
ce0:"Ред.",ce1:"Пауза",ce2:"Старт",ce3:"Запуск",
ce4:"Копия",ce5:"Перем.",ce6:"Удалить",co:"✓ OK",cr:"✗ ОШИБКА",cn:"—",
cna:"без агента",csc:"скрипт",cch:"цепочка",cco:"Свернуть",
tp:"На паузе",tr:"Активна",td0:"Удалена (бэкап)",tr0:"Отправлена на запуск",
tk:"Канбан сохранён",tb:"Бэкап восстановлен",tn:"Без изменений",tc:"Удаление отменено",
tkan:"Сохранить",tkanr:"Проверить",tkand:"Отменить изменения",tkanp:"ожидающих изменений",tcnf:"Отмена",
trun:"Отправлена на запуск",trunf:"Ошибка запуска:",
fl:"Шрифт ",ppt:"Полная инструкция",lo:"Загрузка...",at:"обновлено",
me:"Редактировать",meb:"Закрыть",mev:"Сохранить",mep:"Предпросмотр",
mr:"Бэкапы",mrr:"Обновить",mrs:"Восстановить",
mct:"Подтвердить",mco:"Подтвердить",mdt:"Подтвердить удаление",
msn:"Навыки не выбраны",msl:"Загрузка...",
msf:"фильтр навыков...",msc:"Очистить",msx:"Закрыть",
msnf:"Навыки не найдены.",
lj:"Задача",ls:"Статус",le:"Зап.",lu:"Посл.",le0:"Доставка",lag:"Агент",
mno:"Запустить без агента",mdn:"Имя",msc0:"Расписание",mpr:"Инструкция",
mde:"Доставка",msc1:"Скрипт",msk:"Навыки",mt:"Инструменты",mm:"Модель",
mp:"Провайдер",mb:"Базовый URL",mc:"Контекст других задач",
md:"Дифф / проверка",
mrb:"Бэкапы",mrs0:"Восстанавливает jobs.json всего профиля",
mlb:"Загрузка...",mnb:"Бэкапы не найдены.",
mda:"Перед удалением будет создан бэкап. Восстановить через",
ta:"Запустить сейчас?",tb0:"Может израсходовать кредиты и отправить сообщение в канал.",
tc0:"Скопировать?",td1:"Копия будет создана на паузе со сбросом истории.",
te:"Переместить из",tf:"?",tg:"Бэкапы в обоих профилях.",
th:"Восстановить",ti:"в профиле",tj:"Текущий jobs.json будет сохранён как бэкап.",
tk0:"Введите RESTAURAR для подтверждения.",
tm:"Назначение совпадает с текущим профилем",ts0:"Сохранить изменения?",
ts1:"Сначала будет создан бэкап.",
hh:"Состояние",ha:"Требует внимания",hok:"В норме",herr:"С ошибкой",hov:"Просрочены",
hnx:"Нет следующего запуска",hnv:"Ни разу не запускалась",hde:"Ошибка доставки",hru:"Ошибка выполнения",
hpn:"Задачи, требующие внимания",hne:"Сейчас нет задач, требующих внимания.",
hsr:"источник",htc:"сообщение сокращено",hnr:"Нет результатов для этого фильтра.",
hgo:"Открыть задачу",hsh:"Показать",hhd:"Скрыть",hatr:"просрочка",
dsp:"Скрыть",dsps:"Скрываем...",dsok:"Задача скрыта из панели внимания.",dser:"Не удалось скрыть задачу.",
qs:"Поиск задач",qp:"Поиск по имени, промпту, навыку, доставке",qc:"Очистить поиск",qr:"Сбросить фильтры",qh:"нажмите / для поиска",
nbs:"Следующая",nbo:"Просрочена",nbr:"Выполняется",nbn:"Не запланировано",
nbne:"Нет запланированных активных задач",nbg:"Открыть задачу",tnow:"только что",rle:"ошибка соединения",
mtp:"Целевой профиль",mcn:"Имя копии",tcop:"копия",tdup:"Задача скопирована",tmov:"Задача перемещена в",
vreq:"Обязательное поле",vnop:"Нет другого профиля",vtype:"Введите точно",trh:"Заменяет весь jobs.json профиля.",
msav:"Сохранение...",mrun:"Отправка...",mmore:"Ещё действия",tkant:"Изменения канбана",flt:"Фильтры",sts:"Статус",kcol:"Колонки",prf:"Настройки",prl:"Язык",prt:"Тема",prfn:"Шрифт",
ejnf:"Задача не найдена",epers:"Не удалось сохранить отложенные изменения",
egone:"Задачи больше нет в текущем состоянии сервера.",econf:"отложенных изменений конфликтуют с сервером",
edup:"уже имеет отложенное изменение:",epend1:"отложенное изменение",epend:"отложенных изменений",
ecnf:"Конфликт",ediscq:"Отменить отложенные изменения?",edisc:"Отложенные изменения отменены",
ehttp:"Ошибка HTTP",eunk:"неизвестный сбой",esync:"Изменение сохранено, но планировщик синхронизировался не полностью",
eprof:"Не удалось загрузить профили",efiles:"Некоторые файлы задач не удалось загрузить",
ejobs:"Не удалось обновить задачи",eadm:"Административная операция не выполнена",eskill:"Не удалось загрузить навыки",
erunok:"Задача выполнена успешно",erunf:"Не удалось выполнить задачу",etrack:"Не удалось отследить выполнение",
equeue:"Задача поставлена в очередь",ebatch:"Частичная партия",enapp:"Не применено",eapp:"Применено",tprv:"Предпросмотр создан",tsav:"Сохранено. Бэкап:",
plo:"Загрузка профилей...",pev:"Профили не найдены",pup:"Обновление...","js":"задач","ec":"Откат отменён","sc":"Без изменений."}
};
let cl='pt';
try{cl=localStorage.getItem('cronobs-lang')||'pt'}catch(e){}
function t(k){return(L[cl]&&L[cl][k])||(L.pt&&L.pt[k])||k}
// Tag BCP47 usada por Intl para datas, horas e tempo relativo.
const LOCALE_TAGS={pt:'pt-BR',en:'en-US',es:'es-ES',fr:'fr-FR',zh:'zh-CN',ja:'ja-JP',ru:'ru-RU'};
function localeTag(){return LOCALE_TAGS[cl]||'pt-BR'}
function setLang(l){cl=l;try{localStorage.setItem('cronobs-lang',l)}catch(e){}render();updateStats();updateLastUpdateLabel();renderLangButtons();updateUITexts()}
function renderLangButtons(){
  const w=document.getElementById('lang-picker');if(!w)return;
  const L=[{c:'pt',f:'🇧🇷'},{c:'en',f:'🇺🇸'},{c:'es',f:'🇪🇸'},{c:'fr',f:'🇫🇷'},{c:'zh',f:'🇨🇳'},{c:'ja',f:'🇯🇵'},{c:'ru',f:'🇷🇺'}];
  const cu=L.find(l=>l.c===cl)||L[0];
  const NAMES={pt:'Português',en:'English',es:'Español',fr:'Français',zh:'中文',ja:'日本語',ru:'Русский'};
  w.innerHTML=`<button class="lang-trig" aria-haspopup="true" aria-expanded="false" aria-label="${NAMES[cl]||cl}"
      onclick="toggleLangMenu(event)">${cu.f}</button><div class="lang-dd" id="lang-dd" role="menu">${L.map(l=>`<button class="lang-btn${l.c===cl?' act':''}" role="menuitem" aria-label="${NAMES[l.c]||l.c}" ${l.c===cl?'aria-current="true"':''} onclick="setLang('${l.c}')">${l.f}</button>`).join('')}</div>`;
}
function togglePrefsMenu(event){
  event.stopPropagation();
  const prefs=document.getElementById('prefs');
  const open=prefs.classList.toggle('open');
  document.getElementById('prefs-trigger')?.setAttribute('aria-expanded',String(open));
}
document.addEventListener('click',e=>{
  if(!e.target.closest('#prefs')){
    document.getElementById('prefs')?.classList.remove('open');
    document.getElementById('prefs-trigger')?.setAttribute('aria-expanded','false');
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!modalStack.length){
    document.getElementById('prefs')?.classList.remove('open');
    document.getElementById('prefs-trigger')?.setAttribute('aria-expanded','false');
  }
});

function toggleLangMenu(event){
  event.stopPropagation();
  const dd=document.getElementById('lang-dd');
  const open=dd.classList.toggle('open');
  event.currentTarget.setAttribute('aria-expanded',String(open));
  if(open)dd.querySelector('.lang-btn')?.focus();
}
document.addEventListener('click',e=>{
  const d=document.getElementById('lang-dd');
  if(d&&!e.target.closest('.lang-picker')){
    d.classList.remove('open');
    document.querySelector('.lang-trig')?.setAttribute('aria-expanded','false');
  }
});
function updateUITexts(){
  // Filter buttons
  document.querySelectorAll('#filter-status .filter-btn').forEach(b=>{
    const f=b.dataset.filter;if(f==='all')b.textContent=t('fa');else if(f==='active')b.textContent=t('fb');else if(f==='paused')b.textContent=t('fc');
  });
  // View buttons
  document.querySelectorAll('#view-mode .view-toggle').forEach(b=>{
    const v=b.dataset.view;if(v==='cards')b.textContent=t('va');else if(v==='kanban')b.textContent=t('vb');else if(v==='list')b.textContent=t('vc');
  });
  // Stats labels
  const el=id=>document.getElementById(id);
  [[el('stat-total-lbl'),'st'],[el('stat-active-lbl'),'sa'],[el('stat-paused-lbl'),'sp'],
   [el('stat-exec-lbl'),'se'],[el('stat-profiles-lbl'),'sr']].forEach(([e,k])=>{if(e)e.textContent=t(k)});
  // Empty state
  renderEmptyState();
  // Health filter + attention panel
  document.querySelectorAll('#filter-health .filter-btn').forEach(b=>{
    const h=b.dataset.health;
    b.textContent={all:t('fa'),attention:t('ha'),error:t('herr'),overdue:t('hov'),never_ran:t('hnv')}[h]||b.textContent;
  });
  const hl=document.getElementById('health-label');if(hl)hl.textContent=t('hh');
  const stl=document.getElementById('status-label');if(stl)stl.textContent=t('sts');
  const prl=document.getElementById('prefs-label');if(prl)prl.textContent=t('prf');
  const pll=document.getElementById('prefs-lang-lbl');if(pll)pll.textContent=t('prl');
  const ptl=document.getElementById('prefs-theme-lbl');if(ptl)ptl.textContent=t('prt');
  const pfl=document.getElementById('prefs-font-lbl');if(pfl)pfl.textContent=t('prfn');
  const ftl=document.getElementById('filters-toggle-label');if(ftl)ftl.textContent=t('flt');
  const kdl=document.getElementById('kanban-dimension-label');if(kdl)kdl.textContent=t('kcol');
  const sol=document.getElementById('sort-label');if(sol)sol.textContent=t('ol');
  const dnl=document.getElementById('density-label');if(dnl)dnl.textContent=t('dl');
  // Busca
  const sl=document.getElementById('search-label');if(sl)sl.textContent=t('qs');
  const si=document.getElementById('search-input');
  if(si){si.placeholder=`${t('qp')}  ( / )`;si.setAttribute('aria-label',t('qs'));}
  const sc=document.getElementById('search-clear');if(sc)sc.setAttribute('aria-label',t('qc'));
  const fr=document.getElementById('filter-reset');if(fr)fr.textContent=t('qr');
  // Banner e rótulo de atualização dependem do idioma e do fuso configurado.
  setRefreshLabel();
  updateLastUpdateLabel();
  renderNextBanner();
  const sal=document.getElementById('stat-attention-lbl');if(sal)sal.textContent=t('ha');
  // Backup button
  const bl=document.getElementById('backup-btn-lbl');if(bl)bl.textContent=t('bt');
  // Theme label (will be updated by applyTheme)
  // Font label — updated by applyFontScale
  // Control labels — cada rótulo tem id próprio; adivinhar pelo texto trocava
  // "Profile" por "Visual" sempre que o idioma mudava.
  const pl=document.getElementById('profile-label');if(pl)pl.textContent=t('pl');
  const vl=document.getElementById('view-label');if(vl)vl.textContent=t('vl');
  // Sort select options
  const ss=document.getElementById('sort-select');if(ss){
    ss.options[0].text=t('on');if(ss.options[1])ss.options[1].text=t('ou');if(ss.options[2])ss.options[2].text=t('oo');
  }
  // Density select
  const ds=document.getElementById('density-select');if(ds){
    ds.options[0].text=t('df');if(ds.options[1])ds.options[1].text=t('dc');
  }
  // Kanban dimension select
  const kd=document.getElementById('kanban-dimension');if(kd){
    kd.options[0].text=t('kp');if(kd.options[1])kd.options[1].text=t('ks');
    if(kd.options[2])kd.options[2].text=t('kd');if(kd.options[3])kd.options[3].text=t('ka');
  }
  // Kanban save bar
  const ksb=document.getElementById('kanban-save-btn');if(ksb)ksb.textContent=t('tkan');
  const krb=document.getElementById('kanban-review-btn');if(krb)krb.textContent=t('tkanr');
  const kdb=document.getElementById('kanban-discard-btn');if(kdb)kdb.textContent=t('tkand');
  // Prompt tooltip title
  const ptt=document.querySelector('.prompt-tooltip-title');if(ptt)ptt.textContent=t('ppt');
  // Backup button (header)
  const bbl=document.getElementById('backup-btn-lbl');if(bbl)bbl.textContent=t('bt');
  // Render refreshes dynamic content— let render handle card/list/kanban
}
// ── THEME ─────────────────────────────────────────────────────────────────
function isDayTime() {
  const h = new Date().getHours();
  return h >= 7 && h < 19; // 07h-19h = dia
}

function applyTheme(light) {
  isDark = !light;
  document.body.classList.toggle('light', light);
  document.getElementById('theme-icon').textContent = light ? '☾' : '☀';
  document.getElementById('theme-label').textContent = light ? t('td') : t('tl');
  document.getElementById('theme-toggle')?.setAttribute('aria-pressed', String(light));
  try { localStorage.setItem('cronobs-theme', light ? 'light' : 'dark'); } catch (e) {}
  // As tags de profile usam cor inline por tema; sem repintar ficariam ilegíveis.
  if (allJobs.length) { render(); renderNextBanner(); }
}

function toggleTheme() {
  applyTheme(isDark); // se dark, vai pra light; se light, vai pra dark
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('cronobs-theme'); } catch (e) {}
  if (saved) {
    applyTheme(saved === 'light');
  } else {
    applyTheme(isDayTime());
  }
}

// ── FONT SCALE ───────────────────────────────────────────────────────────
function applyFontScale(scale) {
  scale = Math.round(scale * 10) / 10; // 1 decimal
  scale = Math.max(FONT_MIN, Math.min(FONT_MAX, scale));
  currentFontScale = scale;
  document.documentElement.style.setProperty('--font-scale', scale);
  document.getElementById('font-label').textContent = Math.round(scale * 100) + '%';
  try { localStorage.setItem('cronobs-font-scale', scale); } catch (e) {}
}

function increaseFont() { applyFontScale(currentFontScale + FONT_STEP); }
function decreaseFont() { applyFontScale(currentFontScale - FONT_STEP); }

function initFontScale() {
  applyFontScale(currentFontScale);
}

// ── DELIVER LABELS ────────────────────────────────────────────────────────
// Rótulos amigáveis de canal vêm da configuração do ambiente: IDs de Telegram
// e Discord são dados pessoais e não pertencem ao código do dashboard.
const DELIVER_LABELS = CONFIG.deliver_labels || {};

function parseDeliver(deliver) {
  if (!deliver) return { platform: '—', channel: '—' };
  if (DELIVER_LABELS[deliver]) return DELIVER_LABELS[deliver];
  const [platform, ...rest] = deliver.split(':');
  const id = rest.join(':');
  // Sem rótulo configurado, mostrar só o final do ID evita expor o valor inteiro.
  const short = id ? `…${id.slice(-6)}` : '—';
  return { platform: platform.toUpperCase(), channel: short };
}

// ── CRON HUMAN LABEL ──────────────────────────────────────────────────────
function parseCron(expr) {
  if (!expr) return '—';
  const p = expr.trim().split(/\s+/);
  if (p.length < 5) return expr;
  const [min, hr, dom, month, dow] = p;
  const time = `${hr.padStart(2,'0')}:${min.padStart(2,'0')}`;
  const DOW = { '*':'Diário','1-5':'Seg–Sex','0-6':'Diário',
    '1,5':'Seg, Sex','1':'Seg','2':'Ter','3':'Qua','4':'Qui','5':'Sex','6':'Sáb','0':'Dom' };
  const dayLabel = DOW[dow] ?? dow;
  return `${dayLabel} · ${time}`;
}

// ── TIME UTILS ────────────────────────────────────────────────────────────
function countdown(isoStr) {
  if (!isoStr) return { text: '—', hm: '—', urgency: null, pct: 0 };
  const diff = new Date(isoStr) - new Date();
  if (diff < 0) return { text: 'PASSOU', hm: 'passou', urgency: 'urgent', pct: 100 };
  const totalSec = Math.floor(diff / 1000);
  const totalMin = Math.floor(totalSec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const hm = h > 0 ? `${h}h ${m}min` : `${m}min`;
  const pct = Math.max(0, Math.min(100, Math.round((1 - diff / (24 * 60 * 60 * 1000)) * 100)));
  if (totalMin < 60) return { text: `${m}min`, hm, urgency: 'urgent', pct };
  if (h < 4)         return { text: `${h}h${m > 0 ? m+'m' : ''}`, hm, urgency: 'soon', pct };
  if (h < 24)        return { text: `${h}h`, hm, urgency: null, pct };
  const d = Math.floor(h / 24); const rh = h % 24;
  return { text: `${d}d${rh > 0 ? rh+'h' : ''}`, hm: `${d}d ${rh}h`, urgency: null, pct };
}

// Tempo relativo vem do Intl: cada idioma recebe a forma correta sem que o
// dashboard precise manter prefixos como "há" traduzidos à mão.
function relativeTime(isoStr) {
  if (!isoStr) return t('hnv');
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  const diffMs = date - new Date();
  const minutes = Math.round(diffMs / 60000);
  if (Math.abs(minutes) < 1) return t('tnow');
  const rtf = new Intl.RelativeTimeFormat(localeTag(), { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

function fmtDateTime(isoStr) {
  if (!isoStr) return '—';
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  return date.toLocaleString(localeTag(), {
    day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
    timeZone: DISPLAY_TZ
  }).replace(',', ' ·');
}

function fmtExactDateTime(isoStr) {
  if (!isoStr) return t('hnx');
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  return date.toLocaleString(localeTag(), {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    timeZoneName: 'short', timeZone: DISPLAY_TZ
  }).replace(',', ' ·');
}

function fmtClockTime(date) {
  return date.toLocaleTimeString(localeTag(), {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    timeZone: DISPLAY_TZ
  });
}

function setRefreshLabel() {
  const el = document.getElementById('refresh-label');
  if (el) el.textContent = `${t('sl')} · ${Math.round(REFRESH_MS / 1000)}s`;
}

function updateLastUpdateLabel() {
  const el = document.getElementById('last-update');
  if (!el) return;
  el.textContent = lastFetchAt ? `${t('at')}: ${fmtClockTime(lastFetchAt)}` : `${t('at')}: —`;
}

// ── PROFILE COLORS (cycle) ─────────────────────────────────────────────────
// Evita verde/azul/roxo para não confundir com Skills/Tools/LLM. Cada profile
// tem um par de cores porque o tom que funciona no escuro fica ilegível no claro.
const PROFILE_COLORS = {
  default:    { dark: 'var(--text-primary)', light: 'var(--text-primary)', rgb: null },
  analista:   { dark: '#ff6b6b', light: '#a52020', rgb: '255,107,107' },
  engenheiro: { dark: '#f5b342', light: '#7a4a00', rgb: '245,158,11' },
  particular: { dark: '#f9903f', light: '#8a3708', rgb: '249,115,22' },
};

function profileStyle(profile) {
  const entry = PROFILE_COLORS[profile];
  if (!entry) {
    return isDark
      ? 'background:rgba(255,255,255,0.08);color:#e0e0e0;border:1px solid rgba(255,255,255,0.24)'
      : 'background:rgba(0,0,0,0.05);color:#333333;border:1px solid rgba(0,0,0,0.24)';
  }
  if (!entry.rgb) {
    return `background:var(--bg-raised);color:${isDark ? entry.dark : entry.light};border:1px solid var(--border-visible)`;
  }
  const color = isDark ? entry.dark : entry.light;
  return `background:rgba(${entry.rgb},${isDark ? 0.14 : 0.12});color:${color};border:1px solid rgba(${entry.rgb},0.4)`;
}

// ── NEXT JOB BANNER ───────────────────────────────────────────────────────
// Estado do banner derivado de uma fonte única, para que o tick de 1s e a
// atualização de dados nunca mostrem informações de origens diferentes.
let nextBannerJob = null;

function nextBannerState() {
  const running = allJobs.find(job => {
    const operation = activeJobOperations.get(jobKeyOf(job._profile || 'default', job.id));
    return operation && ['queued', 'running'].includes(operation.status);
  });
  if (running) return { kind: 'running', job: running };

  const scheduled = allJobs
    .filter(job => job.enabled && job.state === 'scheduled' && job.next_run_at)
    .filter(job => !Number.isNaN(new Date(job.next_run_at).getTime()))
    .sort((a, b) => new Date(a.next_run_at) - new Date(b.next_run_at));
  if (!scheduled.length) return { kind: 'none', job: null };

  const job = scheduled[0];
  const overdue = new Date(job.next_run_at) - new Date() < 0;
  return { kind: overdue ? 'overdue' : 'scheduled', job };
}

function bannerCountdownText(state) {
  if (state.kind === 'none') return '—';
  if (state.kind === 'running') return t('nbr');
  const diff = new Date(state.job.next_run_at) - new Date();
  if (diff < 0) return `${t('hatr')} ${formatDuration(Math.abs(diff) / 1000)}`;
  const s = Math.floor(diff / 1000) % 60;
  const m = Math.floor(diff / 60000) % 60;
  const h = Math.floor(diff / 3600000);
  return h > 0 ? `${h}h ${m}min ${s}s` : `${m}min ${s}s`;
}

function paintBannerBar(state) {
  const bar = document.getElementById('next-timer-bar');
  if (!bar) return;
  if (state.kind === 'none') {
    bar.style.height = '0%';
    bar.style.background = 'var(--border-visible)';
    return;
  }
  if (state.kind === 'overdue' || state.kind === 'running') {
    bar.style.height = '100%';
    bar.style.background = 'var(--accent-bright)';
    return;
  }
  const pct = countdown(state.job.next_run_at).pct;
  bar.style.height = pct + '%';
  const ratio = pct / 100;
  const r = Math.round(47 + 149 * ratio);
  const g = Math.round(196 - 169 * ratio);
  const b = Math.round(102 - 76 * ratio);
  bar.style.background = `rgb(${r},${g},${b})`;
}

function renderNextBanner() {
  const state = nextBannerState();
  const banner = document.getElementById('next-banner');
  const nameEl = document.getElementById('next-name');
  const scheduleEl = document.getElementById('next-schedule');
  const deliverEl = document.getElementById('next-deliver');
  const ptag = document.getElementById('next-profile-tag');
  const labelEl = document.getElementById('next-label');
  const tzEl = document.getElementById('next-tz');
  const exactEl = document.getElementById('next-exact');
  if (!nameEl) return;

  nextBannerJob = state.job;
  document.getElementById('next-countdown').textContent = bannerCountdownText(state);
  paintBannerBar(state);
  if (banner) banner.dataset.state = state.kind;
  if (labelEl) {
    const key = { none: 'nbn', running: 'nbr', overdue: 'nbo', scheduled: 'nbs' }[state.kind];
    labelEl.textContent = `↗ ${t(key)}`;
  }

  if (state.kind === 'none') {
    // Sem job agendado, o que sobrasse na tela seria dado obsoleto.
    nameEl.textContent = t('nbne');
    nameEl.disabled = true;
    scheduleEl.textContent = '';
    deliverEl.textContent = '';
    if (exactEl) exactEl.textContent = '';
    if (tzEl) tzEl.textContent = '';
    ptag.style.display = 'none';
    return;
  }

  const job = state.job;
  const deliver = parseDeliver(job.deliver);
  const profile = job._profile || 'default';
  nameEl.textContent = job.name || job.id || '—';
  nameEl.disabled = false;
  nameEl.title = t('nbg');
  scheduleEl.textContent = parseCron(job.schedule?.expr || job.schedule_display || '');
  deliverEl.textContent = `${deliver.platform} · ${deliver.channel}`;
  if (exactEl) exactEl.textContent = job.next_run_at ? fmtExactDateTime(job.next_run_at) : '';
  if (tzEl) tzEl.textContent = localeTimeZoneName();
  ptag.textContent = profile;
  ptag.setAttribute('style', profileStyle(profile));
  ptag.style.display = '';
}

function openNextBannerJob() {
  if (!nextBannerJob) return;
  openEditModal(null, nextBannerJob._profile || 'default', nextBannerJob.id);
}

function updateNextBanner() { renderNextBanner(); }
function tickBanner() { renderNextBanner(); }

// ── PROFILE FILTER DROPDOWN ───────────────────────────────────────────────
// Renderiza as <option> do <select> a partir de availableProfiles (objetos).
// Profiles sem jobs aparecem (fonte = diretório, não jobs). Estados:
// loading, erro e lista vazia têm option dedicada. A seleção é preservada
// quando o profile ainda existe; senão cai para "all".
function buildProfileFilters() {
  const select = document.getElementById('filter-profile');
  if (!select) return;

  // Preservar seleção atual ou validar contra a lista recebida.
  const validIds = availableProfiles.map(p => p.id || p.name);
  if (selectedProfile !== 'all' && !validIds.includes(selectedProfile)) {
    selectedProfile = 'all';
  }

  const prev = select.value;
  select.innerHTML = '';

  // Option "Todos"
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = t('fa');
  select.appendChild(allOpt);

  if (profilesLoading) {
    const opt = document.createElement('option');
    opt.disabled = true;
    opt.textContent = t('plo');
    select.appendChild(opt);
  } else if (profilesError) {
    const opt = document.createElement('option');
    opt.disabled = true;
    opt.textContent = t('eprof');
    select.appendChild(opt);
  } else if (!availableProfiles.length) {
    const opt = document.createElement('option');
    opt.disabled = true;
    opt.textContent = t('pev');
    select.appendChild(opt);
  } else {
    availableProfiles.forEach(p => {
      const id = p.id || p.name;
      const opt = document.createElement('option');
      opt.value = id;
      const desc = p.description ? ` — ${p.description}` : '';
      opt.textContent = `${p.name || id}${desc}`;
      if (p.path) opt.title = p.path;
      select.appendChild(opt);
    });
  }

  // Restaurar valor selecionado (preservar seleção).
  select.value = validIds.includes(selectedProfile) || selectedProfile === 'all'
    ? selectedProfile
    : 'all';
  // Se o valor anterior não está mais disponível e selecionado era específico,
  // o "all" já foi aplicado acima; garantir consistência do select.
  if (!select.value) select.value = 'all';
}

// Fonte de dados injetável — permite trocar a implementação do fetch
// (ex.: mock em testes) sem acoplar ao endpoint real.
let getProfiles = fetchProfiles;

function operationStatusLabel(status) {
  return {
    queued: 'na fila',
    running: 'executando',
    completed: 'concluído',
    failed: 'falhou'
  }[status] || status;
}

// ── SAÚDE OPERACIONAL ────────────────────────────────────────────────────
const HEALTH_EMPTY = { severity: 'ok', needs_attention: false, flags: [], errors: [], overdue_seconds: null };

function jobHealth(job) {
  // O backend é a fonte da classificação; o fallback só evita quebrar a
  // renderização se um job vier de uma resposta antiga sem `_health`.
  return job?._health || HEALTH_EMPTY;
}

function healthFlagLabel(flag) {
  return { run_error: t('hru'), delivery_error: t('hde'), overdue: t('hov'),
           no_next_run: t('hnx'), never_ran: t('hnv') }[flag] || flag;
}

function flagSeverity(flag) {
  if (flag === 'run_error' || flag === 'delivery_error') return 'error';
  if (flag === 'overdue' || flag === 'no_next_run') return 'warning';
  return '';
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d > 0) return `${d}d${h > 0 ? ' ' + h + 'h' : ''}`;
  if (h > 0) return `${h}h${m > 0 ? ' ' + m + 'min' : ''}`;
  return `${m}min`;
}

function healthChipsHtml(job) {
  const health = jobHealth(job);
  if (!health.flags.length) return '';
  const chips = health.flags.map(flag => {
    // Com a duração conhecida, "atrasado há 8h" já diz mais do que o rótulo do
    // filtro; repetir os dois deixa o chip redundante.
    const label = flag === 'overdue' && health.overdue_seconds
      ? `${t('hatr')} ${formatDuration(health.overdue_seconds)}`
      : healthFlagLabel(flag);
    return `<span class="health-chip ${flagSeverity(flag)}">${escapeHtml(label)}</span>`;
  });
  return `<div class="health-chips">${chips.join('')}</div>`;
}

function errorHeadline(message) {
  const firstLine = String(message || '').split('\n').find(line => line.trim()) || '';
  return firstLine.length > 140 ? firstLine.slice(0, 140) + '…' : firstLine;
}

function healthErrorHtml(health, className) {
  // A mensagem completa fica recolhida: o resumo mantém o painel navegável e o
  // detalhe continua a um clique, sem esconder que existe um erro.
  if (!health.errors.length) return '';
  return health.errors.map(err => {
    const when = err.at ? fmtExactDateTime(err.at) : '—';
    const source = err.source === 'delivery' ? t('hde') : t('hru');
    const truncated = err.truncated ? ` · ${t('htc')}` : '';
    return `<details class="health-error">
        <summary class="health-error-summary">
          <span class="health-error-source">${escapeHtml(source)} · ${escapeHtml(when)}${escapeHtml(truncated)}</span>
          <span class="health-error-headline">${escapeHtml(errorHeadline(err.message))}</span>
        </summary>
        <div class="${className}">${escapeHtml(err.message)}</div>
      </details>`;
  }).join('');
}

// ── BUSCA GLOBAL ─────────────────────────────────────────────────────────
function normalizeSearchText(value) {
  // Sem acento e sem caixa: "notificacao" precisa encontrar "notificação".
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function searchHaystack(job) {
  if (job.__haystack) return job.__haystack;
  const deliver = parseDeliver(job.deliver);
  const parts = [
    job.name, job.id, job._profile || 'default', job.prompt,
    job.script, job.skill, job.deliver, deliver.platform, deliver.channel,
    job.model, job.provider, job.workdir, job.origin,
    job.schedule?.expr, job.schedule_display,
    ...(job.skills || []),
    ...(job.enabled_toolsets || []),
    ...(job.context_from || []),
    job.no_agent ? 'no-agent' : 'agent',
  ];
  const haystack = normalizeSearchText(parts.filter(Boolean).join(' '));
  Object.defineProperty(job, '__haystack', { value: haystack, enumerable: false, configurable: true });
  return haystack;
}

function matchesSearch(job) {
  if (!currentSearch) return true;
  const haystack = searchHaystack(job);
  // Todos os termos precisam aparecer, em qualquer ordem e em qualquer campo.
  return normalizeSearchText(currentSearch).split(/\s+/).filter(Boolean)
    .every(term => haystack.includes(term));
}

function filtersAreDefault() {
  return currentStatusFilter === FILTER_DEFAULTS.status
    && currentHealthFilter === FILTER_DEFAULTS.health
    && !currentSearch
    && selectedProfile === 'all';
}

function persistFilters() {
  try {
    localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify({
      status: currentStatusFilter,
      health: currentHealthFilter,
      search: currentSearch,
      profile: selectedProfile,
    }));
  } catch (e) {}
}

function restoreFilters() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(FILTER_STORAGE_KEY) || 'null'); } catch (e) {}
  if (!saved || typeof saved !== 'object') return;
  const statuses = ['all', 'active', 'paused'];
  const healths = ['all', 'attention', 'error', 'overdue', 'never_ran'];
  if (statuses.includes(saved.status)) currentStatusFilter = saved.status;
  if (healths.includes(saved.health)) currentHealthFilter = saved.health;
  if (typeof saved.search === 'string') currentSearch = saved.search.slice(0, 200);
  if (typeof saved.profile === 'string' && saved.profile) {
    selectedProfile = saved.profile;
  } else if (Array.isArray(saved.profiles) && saved.profiles.length) {
    // Compat retroativa com o formato antigo (array).
    selectedProfile = saved.profiles[0] || 'all';
  }
}

function applySearchInput(value) {
  currentSearch = String(value || '').trim();
  persistFilters();
  render();
}

function clearSearch() {
  const input = document.getElementById('search-input');
  if (input) input.value = '';
  applySearchInput('');
  input?.focus();
}

function resetFilters() {
  currentStatusFilter = FILTER_DEFAULTS.status;
  currentHealthFilter = FILTER_DEFAULTS.health;
  currentSearch = '';
  selectedProfile = 'all';
  const input = document.getElementById('search-input');
  if (input) input.value = '';
  syncFilterButtons();
  const profileSel = document.getElementById('filter-profile');
  if (profileSel) profileSel.value = 'all';
  buildProfileFilters();
  persistFilters();
  render();
}

function activeFilterCount() {
  let count = 0;
  if (currentStatusFilter !== FILTER_DEFAULTS.status) count++;
  if (currentHealthFilter !== FILTER_DEFAULTS.health) count++;
  if (selectedProfile !== 'all') count++;
  return count;
}

function toggleFiltersDrawer() {
  const controls = document.querySelector('.controls');
  const toggle = document.getElementById('filters-toggle');
  const open = controls.classList.toggle('filters-open');
  toggle?.setAttribute('aria-expanded', String(open));
}

function syncFilterChrome() {
  const clear = document.getElementById('search-clear');
  if (clear) clear.hidden = !currentSearch;
  const reset = document.getElementById('filter-reset');
  if (reset) reset.hidden = filtersAreDefault();
  // Com os filtros recolhidos, o badge é o único sinal de que há filtro ativo.
  const badge = document.getElementById('filters-badge');
  if (badge) {
    const count = activeFilterCount();
    badge.textContent = count;
    badge.hidden = count === 0;
  }
}

function matchesHealthFilter(job) {
  if (currentHealthFilter === 'all') return true;
  const health = jobHealth(job);
  if (currentHealthFilter === 'attention') return health.needs_attention;
  if (currentHealthFilter === 'error') return health.severity === 'error';
  if (currentHealthFilter === 'overdue') return health.flags.includes('overdue') || health.flags.includes('no_next_run');
  if (currentHealthFilter === 'never_ran') return health.flags.includes('never_ran');
  return true;
}

function attentionJobs() {
  // O painel usa o filtro de profile, mas ignora status e saúde: um job pausado
  // com erro na última execução continua exigindo intervenção. Jobs dispensados
  // saem do painel — o usuário decidiu que não quer agir sobre eles agora.
  const severityRank = { error: 0, warning: 1, ok: 2 };
  return allJobs
    .filter(job => selectedProfile === 'all' || (job._profile || 'default') === selectedProfile)
    .filter(job => job.state !== 'dismissed')
    .filter(job => jobHealth(job).needs_attention)
    .sort((a, b) => {
      const cmp = severityRank[jobHealth(a).severity] - severityRank[jobHealth(b).severity];
      if (cmp !== 0) return cmp;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
}

function renderAttentionPanel() {
  const panel = document.getElementById('attention-panel');
  const list = document.getElementById('attention-list');
  const count = document.getElementById('attention-count');
  const toggle = document.getElementById('attention-toggle');
  const title = document.getElementById('attention-title');
  if (!panel || !list || !count || !toggle || !title) return;

  const jobs = attentionJobs();
  title.textContent = t('hpn');
  count.textContent = jobs.length;
  toggle.textContent = attentionCollapsed ? t('hsh') : t('hhd');
  toggle.setAttribute('aria-expanded', attentionCollapsed ? 'false' : 'true');
  panel.classList.toggle('collapsed', attentionCollapsed);

  if (!jobs.length) {
    panel.classList.remove('visible');
    list.innerHTML = '';
    return;
  }

  panel.classList.add('visible');
  list.innerHTML = jobs.map(job => {
    const health = jobHealth(job);
    const profile = job._profile || 'default';
    const when = health.last_run_at ? fmtExactDateTime(health.last_run_at) : t('hnv');
    const itemSuffix = attentionDomId(profile, job.id);
    return `<li class="attention-item severity-${health.severity}" id="attention-item-${itemSuffix}">
        <div class="attention-item-head">
          <span class="attention-job-name">${escapeHtml(job.name || job.id || '—')}</span>
          <span class="card-profile-tag" style="${profileStyle(profile)}">${escapeHtml(profile)}</span>
          ${healthChipsHtml(job)}
          <span class="attention-when">${escapeHtml(when)}</span>
          <button type="button" class="attention-open"
                  onclick="openEditModal(event, '${escapeJs(profile)}', '${escapeJs(job.id)}')">${t('hgo')}</button>
          <button type="button" class="attention-dismiss" id="dismiss-${itemSuffix}"
                  aria-label="${t('dsp')} ${escapeHtml(job.name || job.id || '')}"
                  onclick="dismissJob(event, '${escapeJs(profile)}', '${escapeJs(job.id)}')">${t('dsp')}</button>
        </div>
        ${healthErrorHtml(health, 'attention-error')}
      </li>`;
  }).join('');
}

function toggleAttentionPanel() {
  attentionCollapsed = !attentionCollapsed;
  try { localStorage.setItem('cronobs-attention-collapsed', attentionCollapsed ? '1' : '0'); } catch (e) {}
  renderAttentionPanel();
}

function focusAttention() {
  currentHealthFilter = 'attention';
  currentStatusFilter = 'all';
  attentionCollapsed = false;
  syncFilterButtons();
  render();
  document.getElementById('attention-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderEmptyState() {
  // Distinguir "não existe job" de "o filtro não retornou nada" evita que um
  // filtro de saúde ativo pareça uma instalação vazia.
  const empty = document.getElementById('empty-state');
  if (!empty) return;
  const heading = empty.querySelector('h3');
  const description = empty.querySelector('p');
  const filtered = currentHealthFilter !== 'all' || currentStatusFilter !== 'all'
    || selectedProfile !== 'all' || !!currentSearch;
  const noResults = allJobs.length > 0 && filtered;
  if (heading) heading.textContent = noResults ? t('hnr') : t('et');
  if (description) description.textContent = t('es');
}

function syncFilterButtons() {
  document.querySelectorAll('#filter-health .filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.health === currentHealthFilter);
  });
  document.querySelectorAll('#filter-status .filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === currentStatusFilter);
  });
}

// ── AÇÕES DO JOB ─────────────────────────────────────────────────────────
// Editar, Pausar/Ativar e Rodar ficam visíveis; ações estruturais entram em um
// menu para reduzir o ruído e o risco de clique acidental.
function jobActionsHtml(profile, jobId, isActive, operation, operationActive) {
  const p = escapeJs(profile);
  const id = escapeJs(jobId);
  const menuId = `actions-${escapeHtml(profile)}-${escapeHtml(jobId)}`;
  return `<div class="job-actions">
      <button class="job-action-btn edit" onclick="openEditModal(event, '${p}', '${id}')">${t('ce0')}</button>
      <button class="job-action-btn ${isActive ? 'danger' : ''}"
              onclick="toggleJobStatus(event, '${p}', '${id}', '${isActive ? 'pause' : 'resume'}')">${isActive ? t('ce1') : t('ce2')}</button>
      <button class="job-action-btn run" ${operationActive ? 'disabled' : ''}
              onclick="runJobNow(event, '${p}', '${id}')">${operationActive ? operationStatusLabel(operation.status) : t('ce3')}</button>
      <span class="job-actions-more" id="${menuId}">
        <button class="job-action-btn struct" aria-haspopup="true" aria-expanded="false"
                aria-label="${escapeHtml(t('mmore'))}"
                onclick="toggleJobActionsMenu(event, '${escapeJs(menuId)}')">⋯</button>
        <span class="job-actions-menu" role="menu">
          <button class="job-action-btn struct" role="menuitem" onclick="duplicateJob(event, '${p}', '${id}')">${t('ce4')}</button>
          <button class="job-action-btn struct" role="menuitem" onclick="moveJob(event, '${p}', '${id}')">${t('ce5')}</button>
          <button class="job-action-btn delete" role="menuitem" onclick="deleteJob(event, '${p}', '${id}')">${t('ce6')}</button>
        </span>
      </span>
    </div>`;
}

function closeJobActionsMenus(except) {
  document.querySelectorAll('.job-actions-more.open').forEach(el => {
    if (el === except) return;
    el.classList.remove('open');
    el.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
  });
}

function toggleJobActionsMenu(event, menuId) {
  event?.stopPropagation();
  const wrap = document.getElementById(menuId);
  if (!wrap) return;
  const willOpen = !wrap.classList.contains('open');
  closeJobActionsMenus(wrap);
  wrap.classList.toggle('open', willOpen);
  wrap.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', String(willOpen));
  if (willOpen) wrap.querySelector('.job-actions-menu .job-action-btn')?.focus();
}

document.addEventListener('click', event => {
  if (!event.target.closest('.job-actions-more')) closeJobActionsMenus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !modalStack.length) closeJobActionsMenus();
});

// ── CARD ─────────────────────────────────────────────────────────────────
function buildCard(job) {
  const isActive = job.state === 'scheduled' && job.enabled;
  const deliver = parseDeliver(job.deliver);
  const schedule = parseCron(job.schedule?.expr || job.schedule_display || '');
  const cd = countdown(job.next_run_at);
  const executions = job.repeat?.completed ?? 0;
  const noAgent = job.no_agent === true;
  const skills = job.skills || [];
  const toolsets = job.enabled_toolsets || [];
  const hasScript = !!job.script;
  const hasModel = !!(job.model && job.model !== 'null');
  const hasChain = !!(job.context_from?.length > 0);
  const profile = job._profile || 'default';
  const jobKey = job.id || `${profile}:${job.name}`;
  const pendingEdit = pendingKanbanEdits.get(job.id);
  const actionProfile = pendingEdit?.type === 'move' ? pendingEdit.profile : profile;
  const operation = activeJobOperations.get(jobKeyOf(actionProfile, job.id));
  const operationActive = operation && ['queued', 'running'].includes(operation.status);
  const collapsed = collapsedJobs.has(jobKey);
  const kanbanEditable = currentView === 'kanban' && kanbanDimension !== 'next_window';

  const health = jobHealth(job);
  const healthChips = healthChipsHtml(job);
  const healthErrors = healthErrorHtml(health, 'card-error-box');

  const lastStatusEl = job.last_status === 'ok'
    ? '<span class="status-ok">✓ OK</span>'
    : job.last_status === 'error'
    ? '<span class="status-error">✗ ERRO</span>'
    : '<span class="status-none">—</span>';

  const skillsHtml = skills.length > 0
    ? `<div class="card-section">
        <div class="section-title">Skills</div>
        <div class="tag-group">
          ${skills.map(s => `<span class="tag tag-skill">${s}</span>`).join('')}
        </div>
       </div>`
    : '';

  const llmParts = [];
  if (hasModel) llmParts.push(`<span class="tag tag-llm">modelo: ${job.model}</span>`);
  if (job.provider) llmParts.push(`<span class="tag tag-llm">${job.provider}</span>`);
  if (noAgent) llmParts.push(`<span class="tag tag-no-agent">${t('cna')}</span>`);
  const llmHtml = llmParts.length > 0
    ? `<div class="card-section">
        <div class="section-title">LLM</div>
        <div class="tag-group">${llmParts.join('')}</div>
       </div>`
    : '';

  const toolParts = [];
  toolsets.forEach(t => toolParts.push(`<span class="tag tag-toolset">${t}</span>`));
  if (hasScript) toolParts.push(`<span class="tag tag-script">${t('csc')}</span>`);
  if (hasChain) toolParts.push(`<span class="tag tag-chain">${t('cch')}</span>`);
  const toolsHtml = toolParts.length > 0
    ? `<div class="card-section">
        <div class="section-title">Tools & Runtime</div>
        <div class="tag-group">${toolParts.join('')}</div>
       </div>`
    : '';

  return `
    <div class="card${currentDensity === 'compact' ? ' compact' : ''}${!isActive ? ' paused' : ''}${collapsed ? ' collapsed' : ''}${pendingEdit ? ' pending-kanban' : ''}${pendingEdit?.conflict_reason ? ' pending-conflict' : ''}${health.severity !== 'ok' ? ' health-' + health.severity : ''}"
         draggable="${kanbanEditable ? 'true' : 'false'}"
         ondragstart="handleKanbanDragStart(event, '${escapeJs(profile)}', '${escapeJs(job.id)}')"
         ondragend="handleKanbanDragEnd(event)"
         data-job-key="${escapeHtml(jobKey)}"
         data-job-id="${escapeHtml(job.id)}"
         data-state="${job.state}"
         data-profile="${profile}"
         data-next="${job.next_run_at || ''}"
         data-last="${job.last_run_at || ''}"
         data-exec="${executions}"
         data-name="${escapeHtml(job.name)}">
      <div class="card-header">
        <div class="card-title-row">
          <div class="card-name">${escapeHtml(job.name)}${promptIcon(job)}</div>
          <div class="card-profile-tag" style="${profileStyle(profile)}">${profile}</div>
        </div>
        <div class="card-header-actions">
          <div class="card-top-metrics">
            ${pendingEdit ? `<div class="pending-badge${pendingEdit.conflict_reason ? ' conflict' : ''}">${pendingEdit.conflict_reason ? 'conflito' : 'pendente'}</div>` : ''}
            ${operation ? `<div class="operation-badge ${operation.status}">${operationStatusLabel(operation.status)}</div>` : ''}
            <div class="status-badge ${isActive ? 'active' : 'paused'}">${isActive ? t('ca') : t('cp')}</div>
            <div class="executions-top">
              <div class="executions-top-number">${executions}</div>
              <div class="executions-top-label">exec.</div>
            </div>
          </div>
          <button class="collapse-btn" title="Fechar/abrir card" onclick="toggleCardCollapse(event, '${escapeJs(jobKey)}')">▾</button>
        </div>
      </div>

      <div class="card-collapsible">
        <div class="card-divider"></div>

        <div class="card-body">
          <div class="info-row">
            <span class="info-label">Schedule</span>
            <span class="info-value highlight">${schedule}</span>
          </div>
          <div class="info-row">
            <span class="info-label">Próximo</span>
            <span class="info-value ${cd.urgency || ''}" data-countdown="${job.next_run_at || ''}">${cd.text}</span>
            <span class="info-value" style="font-size: calc(11px * var(--font-scale));color:var(--text-disabled);margin-left:4px">${job.next_run_at ? fmtDateTime(job.next_run_at) : ''}</span>
          </div>
          <div class="info-row compact-hide">
            <span class="info-label">Último</span>
            <span class="info-value">${relativeTime(job.last_run_at)} · ${lastStatusEl}</span>
          </div>
          ${healthChips}
          ${healthErrors}
        </div>

        <div class="card-section compact-hide">
          <div class="card-stats-row">
            <div class="deliver-block" style="align-items:flex-start">
              <div class="deliver-platform">${deliver.platform}</div>
              <div class="deliver-channel">${deliver.channel}</div>
            </div>
          </div>
        </div>

        ${skillsHtml}
        ${llmHtml}
        ${toolsHtml}
      </div>
      <div class="card-footer">
        ${jobActionsHtml(actionProfile, job.id, isActive, operation, operationActive)}
      </div>
    </div>
  `;
}

function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}
function escapeJs(v) {
  return String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}
function encodePrompt(v) {
  return btoa(unescape(encodeURIComponent(String(v || ''))));
}
function decodePrompt(v) {
  try { return decodeURIComponent(escape(atob(v || ''))); }
  catch(e) { return 'Prompt indisponível ou inválido.'; }
}
function showPromptTooltip(event, encodedPrompt) {
  const tip = document.getElementById('prompt-tooltip');
  const content = document.getElementById('prompt-tooltip-content');
  content.textContent = decodePrompt(encodedPrompt);
  tip.style.display = 'block';
  if (event && typeof event.clientX === 'number' && event.clientX) movePromptTooltip(event);
  else anchorPromptTooltip(event?.currentTarget || event?.target);
}
function movePromptTooltip(event) {
  const tip = document.getElementById('prompt-tooltip');
  if (tip.style.display !== 'block') return;
  placePromptTooltip(event.clientX + 18, event.clientY + 18);
}
// Foco por teclado não tem coordenada de mouse: posicionar pelo próprio ícone.
function anchorPromptTooltip(element) {
  if (!element || !element.getBoundingClientRect) return;
  const box = element.getBoundingClientRect();
  placePromptTooltip(box.left, box.bottom + 8);
}
function placePromptTooltip(x, y) {
  const tip = document.getElementById('prompt-tooltip');
  const rect = tip.getBoundingClientRect();
  let left = x;
  let top = y;
  if (left + rect.width > window.innerWidth - 12) left = window.innerWidth - rect.width - 12;
  if (top + rect.height > window.innerHeight - 12) top = window.innerHeight - rect.height - 12;
  tip.style.left = Math.max(12, left) + 'px';
  tip.style.top = Math.max(12, top) + 'px';
}
function hidePromptTooltip() {
  document.getElementById('prompt-tooltip').style.display = 'none';
}
function togglePromptTooltip(event, encodedPrompt) {
  event.stopPropagation();
  const tip = document.getElementById('prompt-tooltip');
  if (tip.style.display === 'block') hidePromptTooltip();
  else showPromptTooltip(event, encodedPrompt);
}
function promptIcon(job) {
  // Botão, e não span: acessível por teclado, toque e leitor de tela.
  const encoded = encodePrompt(job.prompt || '');
  return `<button type="button" class="prompt-icon" title="${escapeHtml(t('ppt'))}" aria-label="${escapeHtml(t('ppt'))}"
    onclick="togglePromptTooltip(event, '${encoded}')"
    onmouseenter="showPromptTooltip(event, '${encoded}')"
    onmousemove="movePromptTooltip(event)"
    onmouseleave="hidePromptTooltip()"
    onfocus="showPromptTooltip(event, '${encoded}')"
    onblur="hidePromptTooltip()">i</button>`;
}
function toggleCardCollapse(event, jobKey) {
  event.stopPropagation();
  if (collapsedJobs.has(jobKey)) collapsedJobs.delete(jobKey);
  else collapsedJobs.add(jobKey);
  try { localStorage.setItem('cronobs-collapsed', JSON.stringify([...collapsedJobs])); } catch (e) {}
  render();
}

// ── FILTER + SORT ─────────────────────────────────────────────────────────
function jobValue(job, key) {
  const deliver = parseDeliver(job.deliver);
  const isActive = job.state === 'scheduled' && job.enabled;
  if (key === 'name') return job.name || '';
  if (key === 'profile') return job._profile || 'default';
  if (key === 'status') return isActive ? 'ativo' : 'pausado';
  // Ordena do mais grave para o mais saudável quando a direção é ascendente.
  if (key === 'health') return { error: 0, warning: 1, ok: 2 }[jobHealth(job).severity] ?? 3;
  if (key === 'next_run') return job.next_run_at ? new Date(job.next_run_at).getTime() : 9e15;
  if (key === 'last_run') return job.last_run_at ? new Date(job.last_run_at).getTime() : 0;
  if (key === 'executions') return job.repeat?.completed || 0;
  if (key === 'deliver') return `${deliver.platform} ${deliver.channel}`;
  if (key === 'agent') return job.no_agent ? 'no-agent' : 'agent';
  return job[key] ?? '';
}

function compareJobs(a, b, sorts) {
  for (const sort of sorts) {
    const av = jobValue(a, sort.key);
    const bv = jobValue(b, sort.key);
    let cmp = 0;
    if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
    else cmp = String(av).localeCompare(String(bv));
    if (cmp !== 0) return sort.dir === 'desc' ? -cmp : cmp;
  }
  return 0;
}

function getVisible() {
  let jobs = [...allJobs];
  if (currentStatusFilter === 'active')  jobs = jobs.filter(j => j.state === 'scheduled' && j.enabled);
  if (currentStatusFilter === 'paused')  jobs = jobs.filter(j => !j.enabled || j.state !== 'scheduled');
  jobs = jobs.filter(matchesHealthFilter);
  jobs = jobs.filter(matchesSearch);
  if (selectedProfile !== 'all') jobs = jobs.filter(j => (j._profile || 'default') === selectedProfile);

  const sortDir = currentSort === 'last_run' || currentSort === 'executions' ? 'desc' : 'asc';
  jobs.sort((a, b) => compareJobs(a, b, [{ key: currentSort, dir: sortDir }]));
  return jobs;
}


function translateCol(key) {
  const m = {'name':'lj','profile':'pl','status':'ls','health':'hh','executions':'le',
             'next_run':'on','last_run':'ou','deliver':'le0','agent':'lag'};
  return t(m[key]);
}
const LIST_COLUMNS_DEFAULT = [
  ['name','Job'], ['profile','Profile'], ['status','Status'], ['health','Saúde'], ['executions','Exec.'],
  ['next_run','Próximo'], ['last_run','Último'], ['deliver','Entrega'], ['agent','Agente'], ['_actions','Ações']
];
let listColumnOrder = LIST_COLUMNS_DEFAULT.map(c => c[0]);
try { listColumnOrder = JSON.parse(localStorage.getItem('cronobs-list-columns') || 'null') || LIST_COLUMNS_DEFAULT.map(c => c[0]); } catch (e) {}

function listColumns() {
  const byKey = new Map(LIST_COLUMNS_DEFAULT.map(c => [c[0], c]));
  const valid = listColumnOrder.filter(k => byKey.has(k));
  const missing = LIST_COLUMNS_DEFAULT.map(c => c[0]).filter(k => !valid.includes(k));
  listColumnOrder = [...valid, ...missing];
  return listColumnOrder.map(k => byKey.get(k));
}

function saveListColumnOrder() {
  try { localStorage.setItem('cronobs-list-columns', JSON.stringify(listColumnOrder)); } catch (e) {}
}

function handleColumnDragStart(ev, key) {
  draggedListColumn = key;
  ev.dataTransfer.effectAllowed = 'move';
  ev.dataTransfer.setData('text/plain', key);
  ev.currentTarget.classList.add('dragging');
}

function handleColumnDragOver(ev) {
  ev.preventDefault();
  ev.currentTarget.classList.add('drag-over');
}

function handleColumnDragLeave(ev) {
  ev.currentTarget.classList.remove('drag-over');
}

function handleColumnDrop(ev, targetKey) {
  ev.preventDefault();
  document.querySelectorAll('.jobs-table th').forEach(th => th.classList.remove('dragging','drag-over'));
  const sourceKey = draggedListColumn || ev.dataTransfer.getData('text/plain');
  draggedListColumn = null;
  if (!sourceKey || sourceKey === targetKey) return;
  const order = listColumnOrder.filter(k => k !== sourceKey);
  const idx = order.indexOf(targetKey);
  order.splice(idx < 0 ? order.length : idx, 0, sourceKey);
  listColumnOrder = order;
  saveListColumnOrder();
  render();
  showToast('Ordem das colunas salva');
}

function handleColumnDragEnd() {
  draggedListColumn = null;
  document.querySelectorAll('.jobs-table th').forEach(th => th.classList.remove('dragging','drag-over'));
}

function jobKeyOf(profile, jobId) {
  return `${profile || 'default'}::${jobId}`;
}

function kanbanGroup(job) {
  return kanbanGroupForDimension(job, kanbanDimension).label;
}

function kanbanGroupForDimension(job, dimension) {
  const deliver = parseDeliver(job.deliver);
  const isActive = job.state === 'scheduled' && job.enabled;
  if (dimension === 'status') return { label: isActive ? 'Ativos' : 'Pausados', value: isActive ? 'active' : 'paused' };
  if (dimension === 'profile') return { label: job._profile || 'default', value: job._profile || 'default' };
  if (dimension === 'deliver') return { label: `${deliver.platform} · ${deliver.channel}`, value: job.deliver || '' };
  if (dimension === 'agent') return { label: job.no_agent ? t('cna') : t('cl0'), value: job.no_agent ? 'no-agent' : 'llm' };
  if (dimension === 'next_window') {
    if (!job.next_run_at) return { label: 'Sem próxima execução', value: 'none' };
    return { label: fmtExactDateTime(job.next_run_at), value: job.next_run_at };
  }
  return { label: 'Outros', value: 'other' };
}

function kanbanTargets(jobs) {
  if (kanbanDimension === 'status') return [
    { label: 'Ativos', value: 'active' },
    { label: 'Pausados', value: 'paused' }
  ];
  if (kanbanDimension === 'profile') {
    const profiles = availableProfiles.length ? availableProfiles : [...new Set(allJobs.map(j => j._profile || 'default'))];
    return profiles.map(p => ({ label: p, value: p }));
  }
  if (kanbanDimension === 'agent') return [
    { label: t('cl0'), value: 'llm' },
    { label: t('cna'), value: 'no-agent' }
  ];
  if (kanbanDimension === 'next_window') return [
    ...[...new Map(jobs.filter(job => job.next_run_at).map(job => [
      job.next_run_at,
      { label: fmtExactDateTime(job.next_run_at), value: job.next_run_at }
    ])).values()].sort((a, b) => new Date(a.value) - new Date(b.value)),
    ...(jobs.some(job => !job.next_run_at) ? [{ label: 'Sem próxima execução', value: 'none' }] : [])
  ];
  if (kanbanDimension === 'deliver') {
    const map = new Map();
    allJobs.forEach(job => {
      const g = kanbanGroupForDimension(job, 'deliver');
      map.set(g.value, g.label);
    });
    return [...map.entries()].map(([value,label]) => ({ label, value }));
  }
  const seen = new Map();
  jobs.forEach(job => {
    const g = kanbanGroupForDimension(job, kanbanDimension);
    seen.set(g.value, g.label);
  });
  return [...seen.entries()].map(([value,label]) => ({ label, value }));
}

function handleKanbanDragStart(ev, profile, jobId) {
  if (currentView !== 'kanban' || kanbanDimension === 'next_window') {
    ev.preventDefault();
    return;
  }
  draggedKanbanJobKey = jobKeyOf(profile, jobId);
  ev.dataTransfer.effectAllowed = 'move';
  ev.dataTransfer.setData('text/plain', draggedKanbanJobKey);
  ev.currentTarget.classList.add('dragging');
}

function handleKanbanDragEnd(ev) {
  draggedKanbanJobKey = null;
  ev.currentTarget?.classList?.remove('dragging');
  document.querySelectorAll('.kanban-cards').forEach(el => el.classList.remove('drag-over'));
}

function handleKanbanDragOver(ev) {
  if (kanbanDimension === 'next_window') return;
  ev.preventDefault();
  ev.currentTarget.classList.add('drag-over');
}

function handleKanbanDragLeave(ev) {
  ev.currentTarget.classList.remove('drag-over');
}

async function handleKanbanDrop(ev, targetValue, targetLabel) {
  ev.preventDefault();
  ev.currentTarget.classList.remove('drag-over');
  if (kanbanDimension === 'next_window') return;
  const key = draggedKanbanJobKey || ev.dataTransfer.getData('text/plain');
  if (!key) return;
  const [, jobId] = key.split('::');
  const job = allJobs.find(j => j.id === jobId);
  if (!job) return showToast(t('ejnf'));
  const current = kanbanGroupForDimension(job, kanbanDimension);
  if (String(current.value) === String(targetValue)) return;
  const edit = pendingEditForDrop(job, targetValue, targetLabel);
  if (!edit) return;
  queueKanbanEdit(edit);
  draggedKanbanJobKey = null;
}

function pendingEditForDrop(job, targetValue, targetLabel) {
  const serverJob = serverJobs.find(item => item.id === job.id);
  if (!serverJob) return null;
  const profile = serverJob._profile || 'default';
  const existing = pendingKanbanEdits.get(job.id);
  const baseValue = existing?.base_value ?? kanbanDimensionValue(serverJob, kanbanDimension);
  const baseLabel = existing?.base_label ?? kanbanDimensionLabel(serverJob, kanbanDimension);
  const common = {
    dimension: kanbanDimension,
    profile,
    id: job.id,
    job_name: serverJob.name || job.id,
    base_value: baseValue,
    base_label: baseLabel,
    target_value: targetValue,
    target_label: targetLabel,
    created_at: existing?.created_at || new Date().toISOString(),
  };
  if (kanbanDimension === 'profile') return { ...common, type: 'move', target_profile: targetValue };
  if (kanbanDimension === 'status') return { ...common, type: 'status', action: targetValue === 'active' ? 'resume' : 'pause' };
  if (kanbanDimension === 'deliver') return { ...common, type: 'update', deliver: targetValue };
  if (kanbanDimension === 'agent') {
    if (targetValue === 'no-agent' && !job.script) {
      showToast('No-agent exige script. Edite o script antes. Botão te salvando de você mesmo.');
      return null;
    }
    return { ...common, type: 'update', no_agent: targetValue === 'no-agent' };
  }
  return null;
}

function kanbanDimensionValue(job, dimension) {
  if (!job) return null;
  if (dimension === 'profile') return job._profile || 'default';
  if (dimension === 'status') return job.state === 'scheduled' && job.enabled ? 'active' : 'paused';
  if (dimension === 'deliver') return job.deliver || '';
  if (dimension === 'agent') return job.no_agent ? 'no-agent' : 'llm';
  return null;
}

function kanbanDimensionLabel(job, dimension) {
  return kanbanGroupForDimension(job, dimension).label;
}

function loadPendingKanbanEdits() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KANBAN_PENDING_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return new Map();
    const valid = parsed.filter(edit => edit && edit.id && edit.profile &&
      ['profile', 'status', 'deliver', 'agent'].includes(edit.dimension));
    return new Map(valid.slice(-200).map(edit => [edit.id, edit]));
  } catch (error) {
    return new Map();
  }
}

function persistPendingKanbanEdits() {
  try {
    const edits = [...pendingKanbanEdits.values()].map(edit => {
      const stored = { ...edit };
      delete stored.conflict_reason;
      return stored;
    });
    localStorage.setItem(KANBAN_PENDING_STORAGE_KEY, JSON.stringify(edits));
  } catch (error) {
    setPersistentIssue('kanban-storage', t('epers'), [error.message]);
  }
}

function pendingKanbanConflict(edit, serverJob) {
  if (!serverJob) return t('egone');
  const currentValue = kanbanDimensionValue(serverJob, edit.dimension);
  if (String(currentValue ?? '') !== String(edit.base_value ?? '')) {
    return `O servidor mudou de “${edit.base_label}” para “${kanbanDimensionLabel(serverJob, edit.dimension)}”.`;
  }
  return null;
}

function updatePendingConflictIssue() {
  const conflicts = [...pendingKanbanEdits.values()].filter(edit => edit.conflict_reason);
  if (!conflicts.length) return clearPersistentIssue('kanban-conflicts');
  setPersistentIssue(
    'kanban-conflicts',
    `${conflicts.length} ${t('econf')}`,
    conflicts.map(edit => `${edit.job_name}: ${edit.conflict_reason}`)
  );
}

function queueKanbanEdit(edit) {
  const existing = pendingKanbanEdits.get(edit.id);
  if (existing && existing.dimension !== edit.dimension) {
    showToast(`“${edit.job_name}” ${t('edup')} ${existing.dimension}.`);
    return false;
  }
  if (String(edit.target_value ?? '') === String(edit.base_value ?? '')) {
    pendingKanbanEdits.delete(edit.id);
  } else {
    pendingKanbanEdits.set(edit.id, edit);
  }
  persistPendingKanbanEdits();
  rebuildJobsFromServerSnapshot();
  return true;
}

function applyPendingEditLocally(job, edit) {
  if (edit.type === 'move') job._profile = edit.target_profile;
  if (edit.type === 'status') {
    if (edit.action === 'pause') { job.enabled = false; job.state = 'paused'; }
    else { job.enabled = true; job.state = 'scheduled'; }
  }
  if (edit.type === 'update') {
    if ('deliver' in edit) job.deliver = edit.deliver;
    if ('no_agent' in edit) job.no_agent = edit.no_agent;
  }
}

function applyPendingEditsToAllJobs() {
  pendingKanbanEdits.forEach(edit => {
    const serverJob = serverJobs.find(job => job.id === edit.id);
    edit.conflict_reason = pendingKanbanConflict(edit, serverJob);
    const job = allJobs.find(item => item.id === edit.id);
    if (job && !edit.conflict_reason) applyPendingEditLocally(job, edit);
  });
  updatePendingConflictIssue();
}

function rebuildJobsFromServerSnapshot() {
  allJobs = JSON.parse(JSON.stringify(serverJobs));
  applyPendingEditsToAllJobs();
  updateStats();
  buildProfileFilters();
  updateNextBanner();
  render();
}

function updateKanbanSaveBar() {
  const bar = document.getElementById('kanban-save-bar');
  const meta = document.getElementById('kanban-save-meta');
  if (!bar || !meta) return;
  const count = pendingKanbanEdits.size;
  const conflicts = [...pendingKanbanEdits.values()].filter(edit => edit.conflict_reason).length;
  meta.textContent = `${count} ${count === 1 ? t('epend1') : t('epend')}${conflicts ? ` · ${conflicts} conflito${conflicts === 1 ? '' : 's'}` : ''}`;
  bar.classList.toggle('open', count > 0);
}

function kanbanEditLabel(edit) {
  return `${edit.job_name || edit.id}: ${edit.base_label} → ${edit.target_label}`;
}

function kanbanReviewHtml() {
  return `<div class="kanban-review-list">${[...pendingKanbanEdits.values()].map(edit => `
    <div class="kanban-review-item">
      <div class="kanban-review-job">${escapeHtml(edit.job_name || edit.id)}</div>
      <div class="kanban-review-change">${escapeHtml(edit.dimension)} · ${escapeHtml(edit.base_label)} → ${escapeHtml(edit.target_label)}</div>
      ${edit.conflict_reason ? `<div class="kanban-review-conflict">${t('ecnf')}: ${escapeHtml(edit.conflict_reason)}</div>` : ''}
    </div>`).join('')}</div>`;
}

function showKanbanReview(allowSave) {
  if (!pendingKanbanEdits.size) return showToast(t('tn'));
  const hasConflict = [...pendingKanbanEdits.values()].some(edit => edit.conflict_reason);
  const canSave = allowSave && !hasConflict;
  openConfirmModal(
    canSave ? `${t('tkan')}: ${pendingKanbanEdits.size}` : t('tkanr'),
    '',
    canSave ? commitKanbanEdits : () => {},
    {
      title: t('tkant'),
      helpHtml: kanbanReviewHtml(),
      confirmLabel: canSave ? t('tkan') : t('meb'),
      hideCancel: !canSave,
    }
  );
}

function reviewKanbanEdits() {
  showKanbanReview(false);
}

function saveKanbanEdits() {
  showKanbanReview(true);
}

function discardKanbanEdits() {
  if (!pendingKanbanEdits.size) return;
  openConfirmModal(
    `${t('ediscq')} (${pendingKanbanEdits.size})`,
    kanbanReviewHtml(),
    () => {
      pendingKanbanEdits.clear();
      persistPendingKanbanEdits();
      clearPersistentIssue('kanban-conflicts');
      clearPersistentIssue('kanban-batch');
      rebuildJobsFromServerSnapshot();
      showToast(t('edisc'));
    },
    { title: t('tkand'), confirmLabel: t('tkand'), }
  );
}

async function commitKanbanEdits() {
  const edits = [...pendingKanbanEdits.entries()];
  const warnings = [];
  const applied = [];
  const failed = [];
  for (const [jobId, edit] of edits) {
    if (edit.conflict_reason) {
      failed.push(`${kanbanEditLabel(edit)}: ${edit.conflict_reason}`);
      continue;
    }
    try {
      let data = null;
      if (edit.type === 'move') data = await apiPost('/api/job/move', { profile: edit.profile, id: edit.id, target_profile: edit.target_profile });
      if (edit.type === 'status') data = await apiPost('/api/job/status', { profile: edit.profile, id: edit.id, action: edit.action });
      if (edit.type === 'update') data = await apiPost('/api/job/update', edit);
      warnings.push(...operationWarningLines(data));
      applied.push(kanbanEditLabel(edit));
      if (pendingKanbanEdits.get(jobId) === edit) pendingKanbanEdits.delete(jobId);
    } catch (error) {
      failed.push(`${kanbanEditLabel(edit)}: ${error.message}`);
    }
  }

  persistPendingKanbanEdits();
  updateKanbanSaveBar();
  if (failed.length) {
    setPersistentIssue(
      'kanban-batch',
      `${t('ebatch')}: ${applied.length} / ${applied.length + failed.length}`,
      [...applied.map(label => `${t('eapp')}: ${label}`), ...failed.map(label => `${t('enapp')}: ${label}`)]
    );
    showToast(`${t('ebatch')}: ${failed.length} ${failed.length === 1 ? t('epend1') : t('epend')}`);
  } else {
    clearPersistentIssue('kanban-batch');
    reportOperationResult({ partial: warnings.length > 0, warnings: warnings.map(message => ({ message })) }, t('tk'));
  }
  await fetchJobs();
}

function renderKanban(jobs, grid) {
  const groups = new Map();
  const targets = kanbanTargets(jobs);
  targets.forEach(t => groups.set(t.value, { label: t.label, value: t.value, items: [] }));
  jobs.forEach(job => {
    const g = kanbanGroupForDimension(job, kanbanDimension);
    if (!groups.has(g.value)) groups.set(g.value, { label: g.label, value: g.value, items: [] });
    groups.get(g.value).items.push(job);
  });
  const editable = kanbanDimension !== 'next_window';
  const orderedGroups = [...groups.values()];
  if (!editable) {
    orderedGroups.sort((a, b) => {
      if (a.value === 'none') return 1;
      if (b.value === 'none') return -1;
      return new Date(a.value) - new Date(b.value);
    });
  }
  grid.className = 'view-kanban';
  grid.innerHTML = orderedGroups.map(group => `
    <section class="kanban-column${editable ? '' : ' read-only'}">
      <div class="kanban-header">
        <span class="kanban-title">${escapeHtml(group.label)}</span>
        <span class="kanban-count">${group.items.length}</span>
      </div>
      <div class="kanban-cards"
           data-kanban-value="${escapeHtml(group.value)}"
           ${editable ? `ondragover="handleKanbanDragOver(event)"
           ondragleave="handleKanbanDragLeave(event)"
           ondrop="handleKanbanDrop(event, '${escapeJs(group.value)}', '${escapeJs(group.label)}')"` : ''}>
        ${group.items.map(buildCard).join('')}
      </div>
    </section>
  `).join('');
  updateKanbanSaveBar();
}

function listSortMark(key) {
  const idx = listSorts.findIndex(s => s.key === key);
  if (idx < 0) return '';
  return `<span class="sort-mark">${listSorts[idx].dir === 'asc' ? '↑' : '↓'}${idx > 0 ? idx + 1 : ''}</span>`;
}

function setListSort(key, ev) {
  const existing = listSorts.find(s => s.key === key);
  const nextDir = existing?.dir === 'asc' ? 'desc' : 'asc';
  if (ev.shiftKey) {
    listSorts = listSorts.filter(s => s.key !== key);
    listSorts.push({ key, dir: nextDir });
    listSorts = listSorts.slice(-2);
  } else {
    listSorts = [{ key, dir: nextDir }];
  }
  render();
}

function renderListCell(job, key) {
  const isActive = job.state === 'scheduled' && job.enabled;
  const deliver = parseDeliver(job.deliver);
  const profile = job._profile || 'default';
  const operation = activeJobOperations.get(jobKeyOf(profile, job.id));
  const operationActive = operation && ['queued', 'running'].includes(operation.status);
  if (key === 'name') return `<td><span class="table-name">${escapeHtml(job.name)}</span>${promptIcon(job)}</td>`;
  if (key === 'profile') return `<td><span class="card-profile-tag" style="${profileStyle(profile)}">${profile}</span></td>`;
  if (key === 'status') return `<td><span class="status-badge ${isActive ? 'active' : 'paused'}">${isActive ? t('ca') : t('cp')}</span></td>`;
  if (key === 'health') {
    const health = jobHealth(job);
    if (!health.flags.length) return `<td><span class="health-chip ok">${t('hok')}</span></td>`;
    return `<td>${healthChipsHtml(job)}</td>`;
  }
  if (key === 'executions') return `<td class="table-muted">${job.repeat?.completed || 0}</td>`;
  if (key === 'next_run') return `<td>${job.next_run_at ? `${countdown(job.next_run_at).text} <span class="table-muted">${fmtDateTime(job.next_run_at)}</span>` : '<span class="table-muted">—</span>'}</td>`;
  if (key === 'last_run') return `<td>${relativeTime(job.last_run_at)}</td>`;
  if (key === 'deliver') return `<td>${deliver.platform} · ${deliver.channel}</td>`;
  if (key === 'agent') return `<td><span class="tag ${job.no_agent ? 'tag-no-agent' : 'tag-llm'}">${job.no_agent ? t('cna') : t('cl0')}</span></td>`;
  if (key === '_actions') return `<td>${jobActionsHtml(profile, job.id, isActive, operation, operationActive)}</td>`;
  return '<td>—</td>';
}

function renderList(jobs, grid) {
  const sorted = [...jobs].sort((a, b) => compareJobs(a, b, listSorts));
  const cols = listColumns();
  grid.className = 'view-list';
  grid.innerHTML = `
    <div class="jobs-table-wrap">
      <table class="jobs-table">
        <thead><tr>
          ${cols.map(([key,label]) => {
            const sortClick = key === '_actions' ? '' : `onclick="setListSort('${key}', event)"`;
            return `<th draggable="true" data-col="${key}" ${sortClick}
              ondragstart="handleColumnDragStart(event, '${key}')"
              ondragover="handleColumnDragOver(event)"
              ondragleave="handleColumnDragLeave(event)"
              ondrop="handleColumnDrop(event, '${key}')"
              ondragend="handleColumnDragEnd()">${translateCol(key)||label}${key === '_actions' ? '' : listSortMark(key)}</th>`;
          }).join('')}
        </tr></thead>
        <tbody>
          ${sorted.map(job => `<tr>${cols.map(([key]) => renderListCell(job, key)).join('')}</tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

function render() {
  const jobs = getVisible();
  const grid = document.getElementById('grid');
  const empty = document.getElementById('empty-state');
  renderAttentionPanel();
  syncFilterChrome();
  // Com filtro ativo, mostrar o recorte sobre o total evita confundir
  // "poucos jobs" com "poucos resultados".
  document.getElementById('job-count').textContent = jobs.length === allJobs.length
    ? `${jobs.length} ${t('js')}`
    : `${jobs.length} / ${allJobs.length} ${t('js')}`;
  // Cada opção aparece com o rótulo junto, e some inteira quando não se aplica.
  document.getElementById('kanban-dimension-wrap').style.display = currentView === 'kanban' ? 'flex' : 'none';
  document.getElementById('sort-wrap').style.display = currentView === 'cards' ? 'flex' : 'none';
  const showDensity = currentView === 'cards' || currentView === 'kanban';
  document.getElementById('density-wrap').style.display = showDensity ? 'flex' : 'none';

  if (!jobs.length) {
    grid.style.display = 'none';
    empty.style.display = 'block';
    renderEmptyState();
    return;
  }

  grid.style.display = currentView === 'cards' ? 'grid' : (currentView === 'kanban' ? 'flex' : 'block');
  empty.style.display = 'none';

  if (currentView === 'cards') {
    grid.className = '';
    grid.innerHTML = jobs.map(buildCard).join('');
  } else if (currentView === 'kanban') {
    renderKanban(jobs, grid);
  } else {
    renderList(jobs, grid);
  }
  updateUITexts();
}

function updateStats() {
  const total = allJobs.length;
  const active = allJobs.filter(j => j.state === 'scheduled' && j.enabled).length;
  const exec = allJobs.reduce((s, j) => s + (j.repeat?.completed||0), 0);
  const profiles = new Set(allJobs.map(j => j._profile||'default')).size;
  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-active').textContent = active;
  document.getElementById('stat-paused').textContent = total - active;
  document.getElementById('stat-executions').textContent = exec;
  document.getElementById('stat-profiles').textContent = profiles;

  // Saúde: preferir o agregado do servidor; recalcular localmente mantém o
  // indicador coerente com edições pendentes ainda não salvas.
  const attention = allJobs.filter(j => jobHealth(j).needs_attention).length;
  const failing = allJobs.filter(j => jobHealth(j).severity === 'error').length;
  const overdue = allJobs.filter(j => jobHealth(j).flags.includes('overdue')).length;
  const value = document.getElementById('stat-attention');
  const sub = document.getElementById('stat-attention-sub');
  if (value) {
    value.textContent = attention;
    value.classList.toggle('clear', attention === 0);
  }
  if (sub) sub.textContent = `${failing} ${t('herr')} · ${overdue} ${t('hov')}`;
}

function updateCountdowns() {
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const iso = el.getAttribute('data-countdown');
    if (!iso) return;
    const cd = countdown(iso);
    el.textContent = cd.text;
    el.className = `info-value ${cd.urgency||''}`;
  });
}

function renderPersistentIssues() {
  const banner = document.getElementById('error-banner');
  const title = document.getElementById('error-banner-title');
  const details = document.getElementById('error-banner-details');
  if (!banner || !title || !details) return;

  if (!persistentIssues.size) {
    banner.classList.remove('open');
    details.replaceChildren();
    return;
  }

  const issues = [...persistentIssues.values()];
  title.textContent = issues.length === 1 ? issues[0].title : `${issues.length} problemas precisam de atenção`;
  const lines = issues.flatMap(issue => issue.details?.length ? issue.details : [issue.title]);
  details.replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    item.textContent = line;
    return item;
  }));
  banner.classList.add('open');
}

function setPersistentIssue(key, title, details = []) {
  persistentIssues.set(key, { title, details: details.filter(Boolean) });
  renderPersistentIssues();
}

function clearPersistentIssue(key) {
  persistentIssues.delete(key);
  renderPersistentIssues();
}

function dismissPersistentIssues() {
  persistentIssues.clear();
  renderPersistentIssues();
}

async function readJsonResponse(res) {
  const data = await res.json().catch(() => null);
  if (!data) throw new Error(`Resposta inválida do servidor (HTTP ${res.status})`);
  if (!res.ok || data.ok === false) throw new Error(data.error || `${t('ehttp')} ${res.status}`);
  return data;
}

function operationWarningLines(data) {
  return (data?.warnings || []).map(warning => {
    const step = warning.step ? `${warning.step}: ` : '';
    return `${step}${warning.message || warning.code || t('eunk')}`;
  });
}

function reportOperationResult(data, successMessage) {
  const warnings = operationWarningLines(data);
  if (data?.partial || warnings.length) {
    setPersistentIssue(
      'operation',
      t('esync'),
      warnings
    );
    showToast('Alteração salva com alerta');
    return false;
  }
  clearPersistentIssue('operation');
  showToast(successMessage);
  return true;
}

// ── FETCH ─────────────────────────────────────────────────────────────────
async function fetchProfiles() {
  profilesLoading = true;
  buildProfileFilters();
  try {
    const res = await fetch('/api/profiles');
    const data = await readJsonResponse(res);
    // Normaliza para objetos {id, name, description, path} consumindo tanto
    // o contrato enriquecido (task t_f5328138) quanto o formato legado
    // ({name, jobs_path, job_count}) para não quebrar antes do backend evoluir.
    availableProfiles = (data.profiles || []).map(p => ({
      id: p.id || p.name,
      name: p.name || p.id,
      description: p.description || '',
      path: p.path || '',
      is_default: p.is_default || false,
      model: p.model || '',
      gateway_running: p.gateway_running || false,
      job_count: p.job_count || 0,
    }));
    // Ordenar: default primeiro; demais alfabeticamente.
    availableProfiles.sort((a, b) => {
      if (a.is_default || a.id === 'default') return -1;
      if (b.is_default || b.id === 'default') return 1;
      return (a.name || a.id).localeCompare(b.name || b.id);
    });
    profilesError = false;
    clearPersistentIssue('profiles-request');
  } catch (e) {
    // Fallback: deriva profiles dos jobs para não deixar o dropdown vazio.
    const fallbackIds = [...new Set(allJobs.map(j => j._profile || 'default'))].sort();
    availableProfiles = fallbackIds.map(id => ({
      id, name: id, description: '', path: '', is_default: id === 'default', job_count: 0,
    }));
    profilesError = true;
    setPersistentIssue('profiles-request', t('eprof'), [e.message]);
  } finally {
    profilesLoading = false;
    buildProfileFilters();
  }
}

function profileChoices(excludeProfile) {
  const profiles = availableProfiles.length
    ? availableProfiles.map(p => p.id || p.name)
    : [...new Set(allJobs.map(j => j._profile || 'default'))];
  return profiles.filter(p => p !== excludeProfile);
}

async function fetchJobs() {
  const bar = document.getElementById('progress-bar');
  bar.style.width = '40%';
  try {
    const res = await fetch('/api/jobs');
    const data = await readJsonResponse(res);
    serverJobs = data.jobs || [];
    allJobs = JSON.parse(JSON.stringify(serverJobs));
    healthSummary = data.health || null;
    clearPersistentIssue('jobs-request');
    if (data.errors?.length) {
      setPersistentIssue(
        'jobs-files',
        t('efiles'),
        data.errors.map(error => `${error.profile}: ${error.error} (${error.path})`)
      );
    } else {
      clearPersistentIssue('jobs-files');
    }
    applyPendingEditsToAllJobs();
    lastFetchAt = new Date();
    updateLastUpdateLabel();
    await getProfiles();
    bar.style.width = '100%';
    setTimeout(() => bar.style.width = '0%', 400);
    updateStats();
    buildProfileFilters();
    updateNextBanner();
    render();
    document.getElementById('loading').style.display = 'none';
    // `render()` já decide entre grid e estado vazio; reexibir o grid aqui
    // faria um filtro sem resultados mostrar grid vazio e estado vazio juntos.
    setRefreshLabel();
  } catch(e) {
    bar.style.width = '0%';
    document.getElementById('loading').style.display = 'none';
    document.getElementById('refresh-label').textContent = t('rle');
    setPersistentIssue('jobs-request', t('ejobs'), [e.message]);
    console.error(e);
  }
}


// ── ADMIN API / EDITOR ────────────────────────────────────────────────────
function showToast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('open');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('open'), 3200);
}

async function apiPost(path, payload, { reportError = true } = {}) {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Cronobs-Token': API_TOKEN
      },
      body: JSON.stringify(payload || {})
    });
    const data = await readJsonResponse(res);
    if (reportError) clearPersistentIssue('operation-request');
    return data;
  } catch (e) {
    if (reportError) setPersistentIssue('operation-request', t('eadm'), [e.message]);
    throw e;
  }
}

async function fetchSkillsForProfile(profile) {
  profile = profile || 'default';
  currentSkillProfile = profile;
  if (profileSkillsCache.has(profile)) return profileSkillsCache.get(profile);
  const res = await fetch(`/api/skills?profile=${encodeURIComponent(profile)}`);
  const data = await readJsonResponse(res);
  profileSkillsCache.set(profile, data.skills || []);
  return data.skills || [];
}

function selectedSkillsLabel() {
  const skills = [...selectedEditSkills];
  if (!skills.length) return t('msn');
  if (skills.length <= 3) return skills.join(', ');
  return `${skills.length} skills selecionadas · ${skills.slice(0, 3).join(', ')}...`;
}

function syncSelectedSkills() {
  const hidden = document.getElementById('edit-skills');
  if (hidden) hidden.value = [...selectedEditSkills].join(', ');
  const label = document.getElementById('skills-picker-label');
  if (label) label.textContent = selectedSkillsLabel();
}

function renderSkillOptions() {
  const box = document.getElementById('skill-options');
  if (!box) return;
  const q = (document.getElementById('skill-search')?.value || '').trim().toLowerCase();
  const known = new Set(currentSkillOptions.map(s => s.name));
  const missingSelected = [...selectedEditSkills]
    .filter(name => !known.has(name))
    .map(name => ({ name, category: 'fora da lista', source: 'job' }));
  const options = [...missingSelected, ...currentSkillOptions]
    .filter(skill => !q || `${skill.name} ${skill.category || ''}`.toLowerCase().includes(q));
  if (!options.length) {
    box.innerHTML = `<div class="modal-help" style="padding:8px">${t('msnf')}</div>`;
    return;
  }
  box.innerHTML = options.map(skill => {
    const checked = selectedEditSkills.has(skill.name) ? 'checked' : '';
    return `<label class="skill-option">
      <input type="checkbox" ${checked} onchange="toggleSkillSelection('${escapeJs(skill.name)}', this.checked)">
      <span class="skill-option-name">${escapeHtml(skill.name)}</span>
      <span class="skill-option-category">${escapeHtml(skill.category || skill.source || '')}</span>
    </label>`;
  }).join('');
}

function toggleSkillSelection(name, checked) {
  if (checked) selectedEditSkills.add(name);
  else selectedEditSkills.delete(name);
  syncSelectedSkills();
  renderSkillOptions();
}

function clearSelectedSkills() {
  selectedEditSkills.clear();
  syncSelectedSkills();
  renderSkillOptions();
}

function toggleSkillsPicker(event) {
  event?.stopPropagation();
  document.getElementById('skills-picker')?.classList.toggle('open');
}

function closeSkillsPicker() {
  document.getElementById('skills-picker')?.classList.remove('open');
}

async function loadSkillPicker(profile, selectedSkills) {
  selectedEditSkills = new Set(selectedSkills || []);
  currentSkillOptions = [];
  document.getElementById('skill-search').value = '';
  document.getElementById('skills-picker-label').textContent = 'Carregando skills...';
  syncSelectedSkills();
  renderSkillOptions();
  try {
    currentSkillOptions = await fetchSkillsForProfile(profile);
    renderSkillOptions();
    syncSelectedSkills();
  } catch (e) {
    document.getElementById('skills-picker-label').textContent = t('eskill');
    document.getElementById('skill-options').innerHTML = `<div class="modal-help" style="padding:8px">${escapeHtml(e.message)}</div>`;
  }
}

function scheduleText(job) {
  if (job.schedule?.kind === 'interval') return job.schedule.display || `every ${job.schedule.minutes}m`;
  if (job.schedule?.kind === 'cron') return job.schedule.expr || job.schedule.display || job.schedule_display || '';
  return job.schedule_display || '';
}

function joinList(value) {
  return Array.isArray(value) ? value.join(', ') : '';
}

function setInputValue(id, value) {
  document.getElementById(id).value = value ?? '';
}

function modelNameValue(job) {
  if (typeof job.model === 'string') return job.model;
  return job.model?.model || '';
}

function modelProviderValue(job) {
  if (typeof job.model === 'object' && job.model) return job.model.provider || '';
  return '';
}

function openEditModal(event, profile, jobId) {
  event?.stopPropagation();
  const job = allJobs.find(j => (j._profile || 'default') === profile && j.id === jobId);
  if (!job) return showToast(t('ejnf'));
  editingJob = { profile, jobId };
  document.getElementById('modal-title').textContent = job.name;
  document.getElementById('modal-subtitle').textContent = `${profile} · ${job.id}`;
  document.getElementById('edit-name').value = job.name || '';
  document.getElementById('edit-schedule').value = scheduleText(job);
  document.getElementById('edit-prompt').value = job.prompt || '';
  setInputValue('edit-deliver', job.deliver || '');
  setInputValue('edit-script', job.script || '');
  loadSkillPicker(profile, Array.isArray(job.skills) ? job.skills : []);
  setInputValue('edit-toolsets', joinList(job.enabled_toolsets));
  setInputValue('edit-model-name', modelNameValue(job));
  setInputValue('edit-model-provider', modelProviderValue(job));
  setInputValue('edit-base-url', job.base_url || '');
  setInputValue('edit-context-from', joinList(job.context_from));
  document.getElementById('edit-no-agent').checked = !!job.no_agent;
  const diff = document.getElementById('edit-diff');
  diff.textContent = '';
  diff.classList.remove('open');
  openModal('edit-modal', { focus: document.getElementById('edit-name') });
}

function closeEditModal() {
  editingJob = null;
  closeSkillsPicker();
  closeModal('edit-modal');
}

function closeAllModals() {
  // Fecha do topo para a base para que o foco volte na ordem em que abriram.
  while (modalStack.length) closeTopModal();
}

function editPayload() {
  if (!editingJob) throw new Error('No job being edited');
  return {
    profile: editingJob.profile,
    id: editingJob.jobId,
    name: document.getElementById('edit-name').value,
    prompt: document.getElementById('edit-prompt').value,
    schedule_text: document.getElementById('edit-schedule').value,
    deliver: document.getElementById('edit-deliver').value,
    script: document.getElementById('edit-script').value,
    skills_text: document.getElementById('edit-skills').value,
    toolsets_text: document.getElementById('edit-toolsets').value,
    model_name: document.getElementById('edit-model-name').value,
    model_provider: document.getElementById('edit-model-provider').value,
    base_url: document.getElementById('edit-base-url').value,
    context_from_text: document.getElementById('edit-context-from').value,
    no_agent: document.getElementById('edit-no-agent').checked
  };
}

// Enquanto uma ação está em voo o botão fica desabilitado e diz o que faz;
// isso impede disparar a mesma operação administrativa duas vezes.
async function withButtonBusy(button, busyLabel, action) {
  if (!button) return action();
  if (button.disabled) return;
  const originalLabel = button.textContent;
  button.disabled = true;
  if (busyLabel) button.textContent = busyLabel;
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
}

async function previewEdit(event) {
  await withButtonBusy(event?.currentTarget, t('mrun'), async () => {
    try {
      const data = await apiPost('/api/job/preview', editPayload(), { reportError: false });
      const box = document.getElementById('edit-diff');
      box.textContent = data.changed ? data.diff : t('sc');
      box.classList.add('open');
      showToast(data.changed ? t('tprv') : t('sc'));
    } catch (e) {
      const box = document.getElementById('edit-diff');
      box.textContent = e.message;
      box.classList.add('open');
      showToast(e.message);
    }
  });
}

async function saveEdit(event) {
  if (!editingJob) return;
  await withButtonBusy(event?.currentTarget, t('msav'), async () => {
    try {
      const preview = await apiPost('/api/job/preview', editPayload(), { reportError: false });
      const box = document.getElementById('edit-diff');
      box.textContent = preview.changed ? preview.diff : t('sc');
      box.classList.add('open');
      if (!preview.changed) return showToast(t('tn'));
      openConfirmModal(
        t('ts0'),
        t('ts1'),
        async () => {
          const data = await apiPost('/api/job/update', editPayload());
          reportOperationResult(data, `${t('tsav')} ${data.backup ? data.backup.split('/').slice(-2).join('/') : ''}`.trim());
          closeEditModal();
          await fetchJobs();
        },
        { confirmLabel: t('mev') }
      );
    } catch (e) {
      showToast(e.message);
    }
  });
}

async function toggleJobStatus(event, profile, jobId, action) {
  event?.stopPropagation();
  await withButtonBusy(event?.currentTarget, t('mrun'), async () => {
    try {
      const data = await apiPost('/api/job/status', { profile, id: jobId, action });
      reportOperationResult(data, action === 'pause' ? t('tp') : t('tr'));
      await fetchJobs();
    } catch (e) { showToast(e.message); }
  });
}

function trackJobOperation(operation) {
  const key = jobKeyOf(operation.profile, operation.job_id);
  activeJobOperations.set(key, operation);
  render();
  pollJobOperation(operation.id, key);
}

async function pollJobOperation(operationId, key) {
  try {
    const res = await fetch(`/api/operations/${encodeURIComponent(operationId)}`);
    const data = await readJsonResponse(res);
    const operation = data.operation;
    activeJobOperations.set(key, operation);
    render();

    if (operation.status === 'queued' || operation.status === 'running') {
      setTimeout(() => pollJobOperation(operationId, key), 1000);
      return;
    }

    if (operation.status === 'completed') {
      clearPersistentIssue('operation');
      clearPersistentIssue('operation-poll');
      showToast(t('erunok'));
      await fetchJobs();
    } else {
      const message = operation.error || operation.result?.stderr || 'A execução falhou sem detalhes.';
      setPersistentIssue('operation', t('erunf'), [message]);
      showToast(t('erunf'));
    }

    setTimeout(() => {
      activeJobOperations.delete(key);
      render();
    }, 5000);
  } catch (e) {
    setPersistentIssue('operation-poll', t('etrack'), [e.message]);
    activeJobOperations.delete(key);
    render();
  }
}

async function runJobNow(event, profile, jobId) {
  event?.stopPropagation();
  openConfirmModal(
    'Rodar este job agora?',
    'Isso pode consumir créditos/tokens e enviar mensagem no canal configurado.',
    async () => {
      try {
        const data = await apiPost('/api/job/run', { profile, id: jobId });
        trackJobOperation(data.operation);
        showToast(t('equeue'));
      } catch (e) { showToast(e.message); }
    }
  );
}

async function duplicateJob(event, profile, jobId) {
  event?.stopPropagation();
  const job = allJobs.find(j => (j._profile || 'default') === profile && j.id === jobId);
  const choices = profileChoices('');
  openConfirmModal(
    t('tc0'),
    t('td1'),
    async values => {
      try {
        const data = await apiPost('/api/job/duplicate', {
          profile, id: jobId, target_profile: values.target, name: values.name,
        });
        reportOperationResult(data, `${t('tdup')}: ${data.new_job_id}`);
        await fetchJobs();
      } catch (e) { showToast(e.message); }
    },
    {
      confirmLabel: t('ce4'),
      fields: [
        { name: 'target', label: t('mtp'), type: 'select', options: choices.length ? choices : [profile], value: profile },
        { name: 'name', label: t('mcn'), value: `${job?.name || jobId} ${t('tcop')}` },
      ],
      validate: values => {
        if (!values.name) return { field: 'name', message: t('vreq') };
        if (!values.target) return { field: 'target', message: t('vreq') };
        return null;
      },
    }
  );
}

async function moveJob(event, profile, jobId) {
  event?.stopPropagation();
  const choices = profileChoices(profile);
  if (!choices.length) return showToast(t('vnop'));
  openConfirmModal(
    `${t('te')} ${profile}${t('tf')}`,
    t('tg'),
    async values => {
      try {
        const data = await apiPost('/api/job/move', { profile, id: jobId, target_profile: values.target });
        reportOperationResult(data, `${t('tmov')} ${values.target}`);
        await fetchJobs();
      } catch (e) { showToast(e.message); }
    },
    {
      confirmLabel: t('ce5'),
      fields: [
        { name: 'target', label: t('mtp'), type: 'select', options: choices, value: choices[0] },
      ],
      validate: values => {
        if (!values.target) return { field: 'target', message: t('vreq') };
        if (values.target === profile) return { field: 'target', message: t('tm') };
        return null;
      },
    }
  );
}

async function deleteJob(event, profile, jobId) {
  event?.stopPropagation();
  const job = allJobs.find(j => (j._profile || 'default') === profile && j.id === jobId);
  pendingDeleteJob = { profile, jobId };
  document.getElementById('delete-confirm-subtitle').textContent = `${t('mdt')}: ${job?.name || jobId}`;
  openModal('delete-confirm-modal');
}

const dismissingJobs = new Set();

function attentionDomId(profile, jobId) {
  // IDs de job vêm de uuid.hex (a-f0-9) e profiles são slugs simples, então o
  // sufixo é naturalmente seguro para uso em id de elemento. A sanitização
  // garante robustez caso um valor fora do padrão apareça.
  const safe = String(profile) + '-' + String(jobId);
  return safe.replace(/[^a-zA-Z0-9_-]/g, '-');
}

async function dismissJob(event, profile, jobId) {
  event?.stopPropagation();
  // Prevenção de dupla submissão: se já existe um dismiss em andamento para
  // este job, ignora o segundo clique (mouse ou Enter repetido).
  const key = `${profile}:${jobId}`;
  if (dismissingJobs.has(key)) return;
  dismissingJobs.add(key);

  // O botão é recriado a cada render(); localizamos pelo id estável para
  // refletir o estado de carregamento sem depender do event target.
  const suffix = attentionDomId(profile, jobId);
  const btn = document.getElementById(`dismiss-${suffix}`);
  const originalLabel = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = t('dsps');
  }

  try {
    await apiPost(`/api/jobs/${encodeURIComponent(jobId)}/dismiss`, { profile, id: jobId });
    showToast(t('dsok'));
    // Remove o card imediatamente para feedback instantâneo, depois rebusca
    // para sincronizar com o estado persistido pelo backend.
    const li = document.getElementById(`attention-item-${suffix}`);
    if (li) li.remove();
    await fetchJobs();
  } catch (e) {
    showToast(t('dser') + ' ' + e.message);
    if (btn) {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.textContent = originalLabel;
    }
  } finally {
    dismissingJobs.delete(key);
  }
}

// ── MODAIS ────────────────────────────────────────────────────────────────
const FOCUSABLE_SELECTOR = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'summary', '[tabindex]:not([tabindex="-1"])'
].join(',');

function focusableWithin(container) {
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)]
    .filter(el => el.offsetParent !== null || el === document.activeElement);
}

function openModal(id, { focus } = {}) {
  const modal = document.getElementById(id);
  if (!modal) return;
  if (!modalStack.includes(id)) {
    modalReturnFocus.set(id, document.activeElement);
    modalStack.push(id);
  }
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  document.getElementById('modal-backdrop')?.classList.add('open');
  const target = focus || focusableWithin(modal)[0];
  // O foco precisa entrar no diálogo para que teclado e leitor de tela sigam nele.
  requestAnimationFrame(() => target?.focus());
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  const index = modalStack.indexOf(id);
  if (index >= 0) modalStack.splice(index, 1);
  if (!modalStack.length) document.getElementById('modal-backdrop')?.classList.remove('open');
  const previous = modalReturnFocus.get(id);
  modalReturnFocus.delete(id);
  // Devolver o foco a quem abriu o modal evita perder o lugar na página.
  if (previous && document.contains(previous)) previous.focus();
  else if (modalStack.length) focusableWithin(document.getElementById(modalStack[modalStack.length - 1]))[0]?.focus();
}

function topModal() {
  return modalStack.length ? document.getElementById(modalStack[modalStack.length - 1]) : null;
}

function closeTopModal() {
  if (!modalStack.length) return false;
  const id = modalStack[modalStack.length - 1];
  ({
    'edit-modal': closeEditModal,
    'confirm-modal': closeConfirmModal,
    'delete-confirm-modal': closeDeleteConfirmModal,
    'rollback-modal': closeRollbackModal,
  }[id] || (() => closeModal(id)))();
  return true;
}

document.addEventListener('keydown', event => {
  const modal = topModal();
  if (!modal) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeTopModal();
    return;
  }
  if (event.key !== 'Tab') return;
  // Focus trap: Tab circula apenas dentro do diálogo do topo.
  const items = focusableWithin(modal);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  } else if (!modal.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  }
});

// Campos declarados pelo chamador; substituem window.prompt() por um fluxo com
// validação junto do campo e o mesmo visual do restante do dashboard.
let confirmFields = [];

function renderConfirmFields(fields) {
  const wrap = document.getElementById('confirm-fields');
  confirmFields = fields || [];
  if (!wrap) return;
  if (!confirmFields.length) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = confirmFields.map(field => {
    const control = field.type === 'select'
      ? `<select id="confirm-field-${escapeHtml(field.name)}" aria-describedby="confirm-error-${escapeHtml(field.name)}">
           ${(field.options || []).map(option =>
             `<option value="${escapeHtml(option)}"${option === field.value ? ' selected' : ''}>${escapeHtml(option)}</option>`).join('')}
         </select>`
      : `<input id="confirm-field-${escapeHtml(field.name)}" type="text" autocomplete="off"
                value="${escapeHtml(field.value ?? '')}" placeholder="${escapeHtml(field.placeholder || '')}"
                aria-describedby="confirm-error-${escapeHtml(field.name)}">`;
    return `<div class="modal-field">
        <label for="confirm-field-${escapeHtml(field.name)}">${escapeHtml(field.label)}</label>
        ${control}
        ${field.help ? `<div class="modal-help">${escapeHtml(field.help)}</div>` : ''}
        <div class="field-error" id="confirm-error-${escapeHtml(field.name)}" role="alert"></div>
      </div>`;
  }).join('');
}

function confirmFieldValues() {
  const values = {};
  confirmFields.forEach(field => {
    const el = document.getElementById(`confirm-field-${field.name}`);
    values[field.name] = (el?.value ?? '').trim();
  });
  return values;
}

function showFieldError(name, message) {
  const el = document.getElementById(`confirm-error-${name}`);
  const input = document.getElementById(`confirm-field-${name}`);
  if (el) el.textContent = message || '';
  if (input) input.classList.toggle('invalid', !!message);
  if (message) input?.focus();
}

function clearFieldErrors() {
  confirmFields.forEach(field => showFieldError(field.name, ''));
}

function openConfirmModal(message, helpText, onConfirm, options = {}) {
  pendingConfirmCallback = onConfirm;
  document.getElementById('confirm-title').textContent = options.title || t('mct');
  document.getElementById('confirm-subtitle').textContent = message;
  const help = document.getElementById('confirm-help');
  // `helpText` é texto do usuário e nunca vira HTML; `helpHtml` é markup que o
  // próprio dashboard montou e já escapou campo a campo.
  if (options.helpHtml) help.innerHTML = options.helpHtml;
  else help.textContent = helpText || '';
  renderConfirmFields(options.fields);
  const primary = document.getElementById('confirm-primary');
  const headerCancel = document.getElementById('confirm-header-cancel');
  const footerCancel = document.getElementById('confirm-footer-cancel');
  primary.textContent = options.confirmLabel || t('mco');
  primary.disabled = false;
  headerCancel.textContent = options.cancelLabel || t('tcnf');
  footerCancel.textContent = options.cancelLabel || t('tcnf');
  headerCancel.style.display = options.hideCancel ? 'none' : '';
  footerCancel.style.display = options.hideCancel ? 'none' : '';
  pendingConfirmValidate = options.validate || null;
  openModal('confirm-modal');
  const first = document.querySelector('#confirm-fields input, #confirm-fields select');
  (first || primary)?.focus();
}

function closeConfirmModal() {
  pendingConfirmCallback = null;
  pendingConfirmValidate = null;
  confirmFields = [];
  document.getElementById('confirm-fields').innerHTML = '';
  closeModal('confirm-modal');
}

async function executeConfirm() {
  if (!pendingConfirmCallback) return;
  clearFieldErrors();
  const values = confirmFieldValues();
  if (pendingConfirmValidate) {
    const error = pendingConfirmValidate(values);
    if (error) return showFieldError(error.field, error.message);
  }
  const cb = pendingConfirmCallback;
  const primary = document.getElementById('confirm-primary');
  // Bloquear o botão evita disparar a mesma ação administrativa duas vezes.
  primary.disabled = true;
  try {
    pendingConfirmCallback = null;
    closeConfirmModal();
    await cb(values);
  } finally {
    primary.disabled = false;
  }
}

function closeDeleteConfirmModal() {
  pendingDeleteJob = null;
  closeModal('delete-confirm-modal');
}

async function confirmDeleteJob() {
  if (!pendingDeleteJob) return;
  const { profile, jobId } = pendingDeleteJob;
  pendingDeleteJob = null;
  closeDeleteConfirmModal();
  try {
    const data = await apiPost('/api/job/delete', { profile, id: jobId });
    reportOperationResult(data, t('td0'));
    await fetchJobs();
  } catch (e) { showToast(e.message); }
}

function openRollbackModal() {
  openModal('rollback-modal');
  const sel = document.getElementById('rollback-profile');
  sel.innerHTML = (availableProfiles.length ? availableProfiles : ['default']).map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  loadBackups();
}

function closeRollbackModal() {
  closeModal('rollback-modal');
}

async function loadBackups() {
  const profile = document.getElementById('rollback-profile').value || 'default';
  const list = document.getElementById('backup-list');
  list.innerHTML = `<div class="modal-help">${t('mlb')}</div>`;
  try {
    const res = await fetch(`/api/backups?profile=${encodeURIComponent(profile)}&limit=50`);
    const data = await readJsonResponse(res);
    const backups = data.backups || [];
    if (!backups.length) {
      list.innerHTML = `<div class="modal-help">${t('mnb')}</div>`;
      return;
    }
    list.innerHTML = backups.map(b => `
      <div class="backup-item">
        <div class="backup-main">
          <div class="backup-name">${escapeHtml(b.name)}</div>
          <div class="backup-meta">${escapeHtml(b.profile)} · ${new Date(b.modified_at).toLocaleString('pt-BR')} · ${(b.size/1024).toFixed(1)} KB</div>
        </div>
        <button class="job-action-btn danger" onclick="restoreBackup('${escapeJs(b.profile)}', '${escapeJs(b.name)}')">${t('mrs')}</button>
      </div>`).join('');
  } catch (e) {
    list.innerHTML = `<div class="modal-help">${escapeHtml(e.message)}</div>`;
  }
}

const RESTORE_CONFIRM_WORD = 'RESTAURAR';

async function restoreBackup(profile, backup) {
  openConfirmModal(
    `${t('th')} ${backup} ${t('ti')} ${profile}?`,
    t('tj'),
    async () => {
      try {
        const data = await apiPost('/api/backup/restore', { profile, backup });
        reportOperationResult(data, t('tb'));
        closeRollbackModal();
        await fetchJobs();
      } catch (e) {
        showToast(e.message);
      }
    },
    {
      confirmLabel: t('mrs'),
      fields: [
        { name: 'confirm', label: t('tk0'), placeholder: RESTORE_CONFIRM_WORD, help: t('trh') },
      ],
      // Digitar a palavra inteira mantém o rollback de profile como decisão explícita.
      validate: values => values.confirm === RESTORE_CONFIRM_WORD
        ? null
        : { field: 'confirm', message: `${t('vtype')} ${RESTORE_CONFIRM_WORD}` },
    }
  );
}


// ── CONTROLS EVENTS ───────────────────────────────────────────────────────
document.querySelectorAll('#filter-status .filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#filter-status .filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentStatusFilter = btn.dataset.filter;
    persistFilters();
    render();
  });
});

document.querySelectorAll('#filter-health .filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    currentHealthFilter = btn.dataset.health;
    syncFilterButtons();
    persistFilters();
    render();
  });
});

const searchInput = document.getElementById('search-input');
if (searchInput) {
  let searchTimer;
  searchInput.addEventListener('input', () => {
    // Debounce curto: digitar não deve reconstruir a grade a cada tecla.
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applySearchInput(searchInput.value), 140);
  });
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      clearSearch();
    }
  });
}

document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
  const active = document.activeElement;
  const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'
    || active.tagName === 'SELECT' || active.isContentEditable);
  if (typing) return;
  event.preventDefault();
  const input = document.getElementById('search-input');
  input?.focus();
  input?.select();
});

document.getElementById('sort-select').addEventListener('change', e => {
  currentSort = e.target.value;
  render();
});

document.querySelectorAll('#view-mode .view-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#view-mode .view-toggle').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentView = btn.dataset.view;
    render();
  });
});

document.getElementById('kanban-dimension').addEventListener('change', e => {
  kanbanDimension = e.target.value;
  render();
});

document.getElementById('density-select').value = currentDensity;
document.getElementById('density-select').addEventListener('change', e => {
  currentDensity = e.target.value;
  try { localStorage.setItem('cronobs-density', currentDensity); } catch (e) {}
  render();
});

// ── Profile dropdown: change + refetch on open ───────────────────────────
(() => {
  const sel = document.getElementById('filter-profile');
  if (!sel) return;
  // Refetch ao abrir o dropdown (focus/click) — padrão do desktop do Hermes.
  // Evita refetch duplicado se já estiver carregando.
  let openFetched = false;
  sel.value = selectedProfile;
  sel.addEventListener('change', () => {
    selectedProfile = sel.value;
    openFetched = false;
    persistFilters();
    render();
  });
  sel.addEventListener('mousedown', () => {
    openFetched = false;
  });
  sel.addEventListener('focus', () => {
    if (!profilesLoading && !openFetched) {
      openFetched = true;
      getProfiles();
    }
  });
  // Reset do flag ao fechar para permitir novo refetch na próxima abertura.
  sel.addEventListener('blur', () => { openFetched = false; });
})();

document.getElementById('rollback-profile')?.addEventListener('change', loadBackups);

document.addEventListener('click', (event) => {
  const picker = document.getElementById('skills-picker');
  if (picker && !picker.contains(event.target)) closeSkillsPicker();
});

// ── INIT ──────────────────────────────────────────────────────────────────
function manualRefresh() {
  const btn = document.getElementById('sync-btn');
  btn.classList.add('spinning');
  fetchJobs().finally(() => {
    btn.classList.remove('spinning');
    setRefreshLabel();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(fetchJobs, REFRESH_MS);
  });
}

renderLangButtons();
initTheme();
initFontScale();
restoreFilters();
(() => {
  const input = document.getElementById('search-input');
  if (input) input.value = currentSearch;
  syncFilterButtons();
  syncFilterChrome();
})();
fetchJobs();

document.addEventListener('keydown', function(e) {
  if (!(e.metaKey || e.ctrlKey)) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); increaseFont(); }
  else if (e.key === '-')             { e.preventDefault(); decreaseFont(); }
  else if (e.key === '0')             { e.preventDefault(); applyFontScale(1); }
});
refreshTimer = setInterval(fetchJobs, REFRESH_MS);
setInterval(updateCountdowns, 30000);
setInterval(tickBanner, 1000);
setInterval(updateClock, 1000);
updateClock();
