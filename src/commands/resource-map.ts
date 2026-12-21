/** Where a tool is mounted in the command tree, and the parameters the mount sets itself. */
export interface Placement {
  path: string[];
  fixed?: Record<string, unknown>;
}

type Kind = 'models' | 'database' | 'connector' | 'backend' | 'frontend' | 'screen-kit';

/**
 * The tools spell a graph kind in one of two ways: `short` (`screenKit`) or `long`
 * (`ScreenKitGraph`); `none` mounts the tool under the kind group without fixing a kind.
 */
type Spelling = 'short' | 'long' | 'none';

const KIND_VALUES: Record<Kind, { short: string; long: string }> = {
  models: { short: 'models', long: 'ModelsGraph' },
  database: { short: 'database', long: 'DatabaseGraph' },
  connector: { short: 'connector', long: 'DatabaseConnectorGraph' },
  backend: { short: 'backend', long: 'BackendGraph' },
  frontend: { short: 'frontend', long: 'FrontendGraph' },
  'screen-kit': { short: 'screenKit', long: 'ScreenKitGraph' },
};

const ALL_KINDS: Kind[] = ['models', 'database', 'connector', 'backend', 'frontend', 'screen-kit'];
const LOGIC_KINDS: Kind[] = ['backend', 'frontend'];

function at(...path: string[]): Placement[] {
  return [{ path }];
}

function inKinds(args: { kinds: Kind[]; path: string[]; spelling: Spelling }): Placement[] {
  const { spelling } = args;
  return args.kinds.map((kind) => {
    const path = [kind, ...args.path];
    return spelling === 'none'
      ? { path }
      : { path, fixed: { graphKind: KIND_VALUES[kind][spelling] } };
  });
}

function everyKind(...path: string[]): Placement[] {
  return inKinds({ kinds: ALL_KINDS, path, spelling: 'short' });
}

function logicKinds(...path: string[]): Placement[] {
  return inKinds({ kinds: LOGIC_KINDS, path, spelling: 'short' });
}

function logicKindsUnfixed(...path: string[]): Placement[] {
  return inKinds({ kinds: LOGIC_KINDS, path, spelling: 'none' });
}

function logicKindsLong(...path: string[]): Placement[] {
  return inKinds({ kinds: LOGIC_KINDS, path, spelling: 'long' });
}

function graphVariable(verb: string): Placement[] {
  return [...logicKindsLong('variables', verb), ...at('variables', 'graph', verb)];
}

function schemaPlace(args: { kinds: Kind[]; noun: string; place: string }): Placement[] {
  return args.kinds.map((kind) => ({
    path: [kind, args.noun, 'validate'],
    fixed: { place: args.place },
  }));
}

const USER: Record<string, Placement[]> = {
  get_profile: at('user', 'read'),
  rename_profile: at('user', 'rename'),
  set_profile_photo: at('user', 'photo', 'set'),
};

const PROJECTS: Record<string, Placement[]> = {
  list_projects: at('projects', 'list'),
  create_project: at('projects', 'create'),
  delete_project: at('projects', 'delete'),
  clone_project: at('projects', 'clone'),
  export_project_declaration: at('projects', 'export'),
  import_project_declaration: at('projects', 'import'),
  get_project_transfer: at('projects', 'transfers', 'read'),
  revert_project_declaration_import: at('projects', 'transfers', 'revert'),
};

const DEMOS: Record<string, Placement[]> = {
  list_demo_projects: at('demos', 'list'),
  get_demo_project: at('demos', 'read'),
  install_demo_project: at('demos', 'install'),
  list_demo_project_parts: at('demos', 'parts', 'list'),
  read_demo_project_part: at('demos', 'parts', 'read'),
};

const PROJECT: Record<string, Placement[]> = {
  read_project_details: at('project', 'read'),
  update_project_details: at('project', 'update'),
  update_project_name: at('project', 'rename'),
  update_project_description: at('project', 'description', 'update'),
  list_environments: at('project', 'environments', 'list'),
  create_environment: at('project', 'environments', 'create'),
  rename_environment: at('project', 'environments', 'rename'),
  delete_environment: at('project', 'environments', 'delete'),
  set_default_environment: at('project', 'environments', 'set-default'),
  set_project_logo: at('project', 'logo', 'set'),
  set_project_cover: at('project', 'cover', 'set'),
  set_project_screenshots: at('project', 'screenshots', 'set'),
  publish_project_to_demo_catalog: at('project', 'demo', 'publish'),
  update_project_in_demo_catalog: at('project', 'demo', 'update'),
  remove_project_from_demo_catalog: at('project', 'demo', 'delete'),
  list_folders: at('project', 'folders', 'list'),
  create_folder: at('project', 'folders', 'create'),
  rename_folder: at('project', 'folders', 'rename'),
  delete_folder: at('project', 'folders', 'delete'),
  move_to_folder: at('project', 'folders', 'move'),
};

const INTEGRATIONS: Record<string, Placement[]> = {
  list_integrations: at('integrations', 'list'),
  check_integration: at('integrations', 'check'),
  unlink_integration: at('integrations', 'unlink'),
  list_github_repositories: at('integrations', 'repositories', 'list'),
  list_codemagic_applications: at('integrations', 'codemagic-apps', 'list'),
};

const VARIABLES: Record<string, Placement[]> = {
  list_project_variables: at('variables', 'list'),
  save_project_variable: at('variables', 'save'),
  delete_project_variable: at('variables', 'delete'),
  set_project_secret_values: at('variables', 'secrets', 'set'),
  get_project_variables_sync_status: at('variables', 'sync', 'status'),
  list_graph_variables: graphVariable('list'),
  save_graph_variable: graphVariable('save'),
  delete_graph_variable: graphVariable('delete'),
  set_graph_secret_values: [
    ...logicKindsLong('secrets', 'set'),
    ...at('variables', 'graph-secrets', 'set'),
  ],
  list_effective_variables: [
    ...logicKindsLong('effective-variables', 'list'),
    ...at('variables', 'effective', 'list'),
  ],
};

const THEMES: Record<string, Placement[]> = {
  list_project_themes: at('themes', 'list'),
  read_project_theme: at('themes', 'read'),
  create_project_theme: at('themes', 'create'),
  rename_project_theme: at('themes', 'rename'),
  delete_project_theme: at('themes', 'delete'),
  replace_project_theme: at('themes', 'import'),
  export_project_theme_archive: at('themes', 'archive', 'export'),
  import_project_theme_archive: at('themes', 'archive', 'import'),
  list_project_theme_entries: at('themes', 'entries', 'list'),
  read_project_theme_entry: at('themes', 'entries', 'read'),
  save_project_theme_entry: at('themes', 'entries', 'save'),
  delete_project_theme_entry: at('themes', 'entries', 'delete'),
  duplicate_project_theme_entry: at('themes', 'entries', 'clone'),
  write_project_theme_entry_part: at('themes', 'entry-parts', 'write'),
  validate_theme_screen_part: [
    ...at('themes', 'entry-parts', 'validate'),
    ...at('screen-kit', 'theme', 'entry-parts', 'validate'),
  ],
  read_project_theme_settings: at('themes', 'settings', 'read'),
  write_project_theme_settings: at('themes', 'settings', 'write'),
  validate_theme_section: [
    ...at('themes', 'settings', 'validate'),
    ...at('screen-kit', 'theme', 'settings', 'validate'),
  ],
  list_global_themes: at('themes', 'global', 'list'),
  read_global_theme: at('themes', 'global', 'read'),
  list_global_theme_entries: at('themes', 'global-entries', 'list'),
  read_global_theme_entry: at('themes', 'global-entries', 'read'),
  read_global_theme_settings: at('themes', 'global-settings', 'read'),
  list_builtin_theme_templates: at('themes', 'builtin-templates', 'list'),
  search_fonts: at('themes', 'fonts', 'list'),
};

const STORES: Record<string, Placement[]> = {
  list_stores: at('stores', 'list'),
  read_store: at('stores', 'read'),
  save_store: at('stores', 'save'),
  delete_store: at('stores', 'delete'),
  describe_store_profile: [
    ...at('stores', 'profile', 'read'),
    ...at('database', 'store-profile', 'read'),
  ],
};

const ASSETS: Record<string, Placement[]> = {
  list_assets: at('assets', 'list'),
  upload_asset: at('assets', 'upload'),
  rename_asset: at('assets', 'rename'),
  delete_asset: at('assets', 'delete'),
  sign_asset_url: at('assets', 'sign'),
  request_file_upload: at('assets', 'uploads', 'create'),
};

const MEMBERS: Record<string, Placement[]> = {
  list_project_users: at('members', 'list'),
  invite_project_user: at('members', 'invite'),
  change_project_user_role: at('members', 'role', 'set'),
  remove_project_user: at('members', 'delete'),
};

const PROJECT_GRAPH: Record<string, Placement[]> = {
  get_project_graph: [
    ...at('project', 'graph', 'read'),
    ...inKinds({ kinds: ALL_KINDS, path: ['list'], spelling: 'long' }),
  ],
  list_project_graph_variants: at('project', 'variants', 'list'),
  create_project_graph_node: at('project', 'nodes', 'create'),
  update_project_graph_node: at('project', 'nodes', 'update'),
  delete_project_graph_node: at('project', 'nodes', 'delete'),
  clone_project_graph_node: at('project', 'nodes', 'clone'),
  set_project_graph_node_dependencies: at('project', 'dependencies', 'set'),
  analyze_graph_dependencies: at('project', 'dependencies', 'analyze'),
  set_project_graph_node_packages: at('project', 'packages', 'set'),
  resolve_reference: at('project', 'refs', 'resolve'),
  validate_project_graph: at('project', 'validate'),
  get_project_graph_validation: at('project', 'validations', 'read'),
  list_versions: at('project', 'versions', 'list'),
  get_published_bundle_url: at('project', 'bundles', 'sign'),
  export_project_code: at('project', 'code', 'export'),
  get_publish_plan: at('project', 'publish', 'plan'),
  get_publish_status: at('project', 'publish', 'status'),
  start_project_publish: at('project', 'publish', 'start'),
  start_graph_publish: [
    ...at('project', 'publish', 'start-graph'),
    ...inKinds({ kinds: ALL_KINDS, path: ['publish', 'start'], spelling: 'long' }),
  ],
  get_deploy_plan: at('project', 'deploy', 'plan'),
  get_deploy_status: at('project', 'deploy', 'status'),
  read_project_graph_versions: at('project', 'deploy', 'versions'),
  start_project_deploy: at('project', 'deploy', 'start'),
  start_graph_deploy: at('project', 'deploy', 'start-graph'),
  flush_graph_deployment: inKinds({
    kinds: ['backend', 'database', 'connector', 'screen-kit'],
    path: ['deploy', 'flush'],
    spelling: 'long',
  }),
  get_project_billing: at('project', 'billing', 'read'),
  list_project_hosting_resources: at('project', 'hosting', 'list'),
  save_project_hosting_resource: at('project', 'hosting', 'save'),
  delete_project_hosting_resource: at('project', 'hosting', 'delete'),
  list_project_deployment_targets: at('project', 'targets', 'list'),
  save_project_deployment_target: at('project', 'targets', 'save'),
  delete_project_deployment_target: at('project', 'targets', 'delete'),
  unbind_project_deployment_target: at('project', 'targets', 'unbind'),
};

const EVERY_GRAPH: Record<string, Placement[]> = {
  get_graph_version_state: everyKind('status'),
  validate_graph: everyKind('validate'),
  list_graph_nodes: everyKind('nodes', 'list'),
  read_graph_node: everyKind('nodes', 'read'),
  delete_nodes: everyKind('nodes', 'delete'),
  clone_node: everyKind('nodes', 'clone'),
  move_nodes: everyKind('nodes', 'move'),
  set_node_tags: everyKind('node-tags', 'set'),
  set_node_colors: everyKind('node-colors', 'set'),
  rename_node: inKinds({
    kinds: ['models', 'database', 'connector'],
    path: ['nodes', 'rename'],
    spelling: 'short',
  }),
  rename_field: inKinds({
    kinds: ['models', 'database'],
    path: ['fields', 'rename'],
    spelling: 'short',
  }),
  align_graph: everyKind('align'),
  align_subtree: logicKinds('align-subtree'),
  export_graph: everyKind('export'),
  get_graph_export: everyKind('exports', 'read'),
  import_graph: everyKind('import'),
  export_graph_code: everyKind('code', 'export'),
  validate_schema: [
    ...schemaPlace({ kinds: ['models'], noun: 'schemas', place: 'modelsNode' }),
    ...schemaPlace({ kinds: ['database'], noun: 'schemas', place: 'databaseEntity' }),
    ...schemaPlace({ kinds: ['screen-kit'], noun: 'schemas', place: 'screenKitType' }),
    ...schemaPlace({ kinds: LOGIC_KINDS, noun: 'types', place: 'blockType' }),
    ...schemaPlace({ kinds: LOGIC_KINDS, noun: 'event-bodies', place: 'transportEventBody' }),
  ],
};

const MODELS: Record<string, Placement[]> = {
  write_model_node: at('models', 'nodes', 'write'),
  write_model_schemas: at('models', 'openapi', 'write'),
  write_model_fields: at('models', 'fields', 'write'),
};

const DATABASE: Record<string, Placement[]> = {
  list_entities: at('database', 'entities', 'list'),
  read_entity: at('database', 'entities', 'read'),
  write_entity: at('database', 'entities', 'write'),
  validate_entity: at('database', 'entities', 'validate'),
  entity_skeleton: at('database', 'entities', 'skeleton'),
  validate_key: at('database', 'key', 'validate'),
  validate_driver: at('database', 'driver', 'validate'),
  validate_defaults: at('database', 'defaults', 'validate'),
  validate_indexes: at('database', 'indexes', 'validate'),
  validate_relations: at('database', 'relations', 'validate'),
  remove_field: at('database', 'fields', 'delete'),
  write_entity_fields: at('database', 'fields', 'write'),
  describe_database_migration: at('database', 'migration', 'read'),
  validate_access: [
    ...at('database', 'access', 'validate'),
    ...at('connector', 'access', 'validate'),
  ],
};

const CONNECTOR: Record<string, Placement[]> = {
  list_operations: at('connector', 'operations', 'list'),
  read_operation: at('connector', 'operations', 'read'),
  write_operation: at('connector', 'operations', 'write'),
  validate_operation: at('connector', 'operations', 'validate'),
  operation_skeleton: at('connector', 'operations', 'skeleton'),
  plan_entity_operations: at('connector', 'operations', 'plan'),
  validate_operation_kind: at('connector', 'envelope', 'validate'),
  validate_where: at('connector', 'where', 'validate'),
  validate_order: at('connector', 'order', 'validate'),
  validate_include: at('connector', 'include', 'validate'),
  validate_values: at('connector', 'values', 'validate'),
  sql_skeleton: at('connector', 'sql', 'skeleton'),
  get_index_requirement: at('connector', 'index-requirements', 'read'),
  read_target_entity: at('connector', 'target-entities', 'read'),
};

const LOGIC: Record<string, Placement[]> = {
  read_block: logicKinds('blocks', 'read'),
  write_block: logicKinds('blocks', 'write'),
  validate_block: logicKinds('blocks', 'validate'),
  block_skeleton: logicKindsUnfixed('blocks', 'skeleton'),
  write_block_steps: logicKinds('steps', 'write'),
  validate_step: logicKinds('steps', 'validate'),
  validate_extension_step: logicKinds('extension-steps', 'validate'),
  read_program: logicKinds('programs', 'read'),
  write_program: logicKinds('programs', 'write'),
  validate_program: logicKinds('programs', 'validate'),
  program_skeleton: logicKinds('programs', 'skeleton'),
  read_transport: logicKinds('transports', 'read'),
  write_transport: logicKinds('transports', 'write'),
  validate_transport: logicKinds('transports', 'validate'),
  transport_skeleton: logicKinds('transports', 'skeleton'),
  read_transport_event: logicKinds('events', 'read'),
  write_transport_event: logicKinds('events', 'write'),
  validate_transport_event: logicKinds('events', 'validate'),
  list_transport_events: logicKindsUnfixed('event-types', 'list'),
  list_callable_events: logicKinds('callable-events', 'list'),
  validate_handler: logicKinds('handlers', 'validate'),
  validate_path_template: logicKinds('path-templates', 'validate'),
};

const SCREEN_KIT: Record<string, Placement[]> = {
  read_screen: at('screen-kit', 'screens', 'read'),
  write_screen: at('screen-kit', 'screens', 'write'),
  validate_screen: at('screen-kit', 'screens', 'validate'),
  rename_screen: at('screen-kit', 'screens', 'rename'),
  screen_skeleton: at('screen-kit', 'screens', 'skeleton'),
  write_screen_part: at('screen-kit', 'screen-parts', 'write'),
  validate_screen_part: at('screen-kit', 'screen-parts', 'validate'),
  read_screen_surroundings: at('screen-kit', 'surroundings', 'read'),
  custom_screen_skeleton: at('screen-kit', 'custom-screens', 'skeleton'),
  custom_component_skeleton: at('screen-kit', 'custom-components', 'skeleton'),
  list_routes: at('screen-kit', 'routes', 'list'),
  connect_screens: at('screen-kit', 'routes', 'create'),
  write_screen_routes: at('screen-kit', 'routes', 'write'),
  delete_routes: at('screen-kit', 'routes', 'delete'),
  replace_graph_theme: at('screen-kit', 'theme', 'choose'),
  export_graph_theme: at('screen-kit', 'theme', 'export'),
  import_graph_theme: at('screen-kit', 'theme', 'import'),
  read_theme_settings: at('screen-kit', 'theme', 'settings', 'read'),
  write_theme_settings: at('screen-kit', 'theme', 'settings', 'write'),
  list_theme_entries: at('screen-kit', 'theme', 'entries', 'list'),
  read_theme_entry: at('screen-kit', 'theme', 'entries', 'read'),
  save_theme_entry: at('screen-kit', 'theme', 'entries', 'save'),
  delete_theme_entry: at('screen-kit', 'theme', 'entries', 'delete'),
  duplicate_theme_entry: at('screen-kit', 'theme', 'entries', 'clone'),
  write_theme_entry_part: at('screen-kit', 'theme', 'entry-parts', 'write'),
  read_figma_board: at('screen-kit', 'figma', 'read'),
  preview_figma_board_import: at('screen-kit', 'figma', 'preview'),
  import_figma_board: at('screen-kit', 'figma', 'import'),
  get_app_build_artifact_url: at('screen-kit', 'build-artifacts', 'sign'),
};

const REFERENCE: Record<string, Placement[]> = {
  get_product_overview: at('reference', 'overview', 'read'),
  list_reference_examples: at('reference', 'examples', 'list'),
  get_reference_example: at('reference', 'examples', 'read'),
  read_reference_example_part: at('reference', 'parts', 'read'),
  list_reference_chains: at('reference', 'chains', 'list'),
  show_reference_chain: at('reference', 'chains', 'read'),
};

const RUNS: Record<string, Placement[]> = {
  run_start: at('runs', 'start'),
  run_state: at('runs', 'read'),
  run_next: at('runs', 'next'),
  run_answer: at('runs', 'answer'),
  run_cancel: at('runs', 'cancel'),
  step_task: at('runs', 'steps', 'read'),
  step_file: at('runs', 'steps', 'file'),
  step_call: at('runs', 'steps', 'call'),
  step_return: at('runs', 'steps', 'return'),
  signature_of_part: at('runs', 'steps', 'signature'),
};

export const RESOURCE_MAP: Record<string, Placement[]> = {
  ...USER,
  ...PROJECTS,
  ...DEMOS,
  ...PROJECT,
  ...INTEGRATIONS,
  ...VARIABLES,
  ...THEMES,
  ...STORES,
  ...ASSETS,
  ...MEMBERS,
  ...PROJECT_GRAPH,
  ...EVERY_GRAPH,
  ...MODELS,
  ...DATABASE,
  ...CONNECTOR,
  ...LOGIC,
  ...SCREEN_KIT,
  ...REFERENCE,
  ...RUNS,
};

const KIND_NAMES: Record<Kind, string> = {
  models: 'models graph',
  database: 'database graph',
  connector: 'database connector graph',
  backend: 'backend graph',
  frontend: 'frontend graph',
  'screen-kit': 'ScreenKit graph',
};

const DEPLOYED_KINDS: Kind[] = ['backend', 'database', 'connector', 'screen-kit'];

/** The subgroups every kind has: `noun` reads "<noun> of the <kind> graph". */
const EVERY_KIND_GROUPS: Record<string, string> = {
  nodes: 'Nodes',
  'node-tags': 'Tags of the nodes',
  'node-colors': 'Colors of the nodes',
  exports: 'Exports',
  code: 'Generated code',
  publish: 'Publishing',
};

const LOGIC_GROUPS: Record<string, string> = {
  blocks: 'Blocks',
  steps: 'Steps of the blocks',
  'extension-steps': 'Extension steps of the blocks',
  types: 'Types of the blocks',
  programs: 'Custom programs',
  transports: 'Transports',
  events: 'Transport events',
  'event-bodies': 'Bodies of the transport events',
  'event-types': 'Event types of the transports',
  'callable-events': 'Events a block can call',
  handlers: 'Handlers of the transport events',
  'path-templates': 'Path templates of the transport events',
  variables: 'Variables',
  secrets: 'Secret values of the variables',
  'effective-variables': 'Variables in effect',
};

const KIND_GROUPS: Record<Kind, Record<string, string>> = {
  models: {
    fields: 'Fields of the models',
    openapi: 'OpenAPI schemas',
    schemas: 'Schemas of the model nodes',
  },
  database: {
    entities: 'Entities',
    fields: 'Fields of the entities',
    key: 'Keys of the entities',
    driver: 'Driver settings of the entities',
    defaults: 'Default values of the fields',
    indexes: 'Indexes of the entities',
    relations: 'Relations between the entities',
    access: 'Access rules',
    schemas: 'Schemas of the entities',
    migration: 'The migration of the next publish',
    'store-profile': 'The profile of the store',
  },
  connector: {
    operations: 'Operations',
    envelope: 'Envelopes of the operations',
    where: 'Filters of the operations',
    order: 'Sort orders of the operations',
    include: 'Included relations of the operations',
    values: 'Written values of the operations',
    sql: 'SQL of the operations',
    access: 'Access rules',
    'index-requirements': 'Indexes the operations need',
    'target-entities': 'Entities the operations target',
  },
  backend: LOGIC_GROUPS,
  frontend: LOGIC_GROUPS,
  'screen-kit': {
    screens: 'Screens',
    'screen-parts': 'Parts of the screens',
    surroundings: 'What surrounds a screen',
    'custom-screens': 'Custom screens',
    'custom-components': 'Custom components',
    routes: 'Routes between the screens',
    schemas: 'Schemas of the types',
    theme: 'The theme',
    'theme entries': 'Entries of the theme',
    'theme entry-parts': 'Parts of the theme entries',
    'theme settings': 'Settings of the theme',
    figma: 'Figma boards',
    'build-artifacts': 'App build artifacts',
  },
};

const TOP_GROUPS: Record<string, string> = {
  user: 'Your profile: read, rename, photo',
  projects: 'Projects: list, create, delete, clone, declaration export and import, transfers',
  demos: 'The demo catalog: list, read, install, parts',
  project:
    'One project: details, environments, images, demo catalog entry, folders, and its graph by version: nodes, dependencies, validation, publish, deploy, versions',
  integrations: 'Integrations: list, check, unlink, GitHub repositories, Codemagic applications',
  variables: 'Project and graph variables, secrets, sync status, effective variables',
  themes: 'Project themes, global themes, built-in templates, fonts',
  stores: 'Stores: list, read, save, delete, profile',
  assets: 'Assets: list, upload, rename, delete, sign',
  members: 'Project users and their roles',
  reference: 'Reference examples, chains, product overview',
  runs: 'Runs of the PrimeGraph team: start, read, next, answer, cancel',
};

const NESTED_GROUPS: Record<string, string> = {
  'user photo': 'Your profile photo',
  'projects transfers': 'Declaration import and export transfers',
  'demos parts': 'Parts of a demo project',
  'project cover': 'The cover image of the project',
  'project demo': 'The entry of the project in the demo catalog',
  'project description': 'The description of the project',
  'project environments': 'Environments of the project',
  'project folders': 'Folders of the project',
  'project logo': 'The logo of the project',
  'project screenshots': 'Screenshots of the project',
  'integrations codemagic-apps': 'Codemagic applications of an integration',
  'integrations repositories': 'GitHub repositories of an integration',
  'variables effective': 'Variables in effect for a graph',
  'variables graph': 'Variables of a graph',
  'variables graph-secrets': 'Secret values of graph variables',
  'variables secrets': 'Secret values of project variables',
  'variables sync': 'Sync status of the project variables',
  'themes archive': 'Theme archives',
  'themes builtin-templates': 'Built-in theme templates',
  'themes entries': 'Entries of a project theme',
  'themes entry-parts': 'Parts of the entries of a project theme',
  'themes fonts': 'Fonts',
  'themes global': 'Global themes',
  'themes global-entries': 'Entries of a global theme',
  'themes global-settings': 'Settings of a global theme',
  'themes settings': 'Settings of a project theme',
  'stores profile': 'The profile of a store',
  'assets uploads': 'File uploads',
  'members role': 'The role of a project user',
  'project graph': 'The project graph',
  'project bundles': 'Published bundles',
  'project code': 'Generated code of the project',
  'project dependencies': 'Dependencies between the graphs',
  'project deploy': 'Deployment of the project',
  'project billing': 'The plan and the credits',
  'project hosting': 'Hosting resources',
  'project nodes': 'Nodes of the project graph',
  'project packages': 'Packages of the graphs',
  'project publish': 'Publishing of the project',
  'project refs': 'References between the graphs',
  'project targets': 'Deployment targets',
  'project validations': 'Validation results of the project graph',
  'project variants': 'Variants of the project graph',
  'project versions': 'Published versions of the project graph',
  'reference chains': 'Reference chains',
  'reference examples': 'Reference examples',
  'reference overview': 'The product overview',
  'reference parts': 'Parts of the reference examples',
  'runs steps': 'Steps of a run, handed to the agents that work on them',
};

function kindGroups(kind: Kind): Record<string, string> {
  const name = KIND_NAMES[kind];
  const groups: Record<string, string> = {
    [kind]: `The ${name}: version state, nodes, validation, export and import, its own tools`,
  };
  const nouns: Record<string, string> = { ...EVERY_KIND_GROUPS, ...KIND_GROUPS[kind] };
  if (DEPLOYED_KINDS.includes(kind)) {
    nouns['deploy'] = 'Deployment';
  }
  for (const [noun, text] of Object.entries(nouns)) {
    groups[`${kind} ${noun}`] = `${text} of the ${name}`;
  }
  return groups;
}

/** A short description of every group of the command tree, keyed by the space-joined path. */
export const GROUP_DESCRIPTIONS: Record<string, string> = {
  ...TOP_GROUPS,
  ...NESTED_GROUPS,
  ...Object.fromEntries(ALL_KINDS.flatMap((kind) => Object.entries(kindGroups(kind)))),
};
