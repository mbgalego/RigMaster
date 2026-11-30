# Code Review — Pull `b66a227..9786aca`

**Repositório:** `/home/miguel/Projects/RigMaster`
**Branch:** `main` @ `9786aca`
**Data da revisão:** 2026-11-29
**Âmbito:** alterações trazidas pelo `git pull --ff-only` (fast-forward, 103 ficheiros, ~18 262 inserções / 1 159 remoções).

## Commits revistos

| Commit | Descrição |
|---|---|
| `02b7911` | `feat: implement obstacle-free exam dock placement` |
| `993bcee` | `feat: add driving school system integration` |
| `48ef78e` | `feat(gps): implement GPS navigation system` |
| `89dcf41` | `feat: add hub-specific mission dispatching` |
| `9786aca` | `feat: add economic career mode and expand vehicle catalog` |

## Estado de saúde do repositório (verificado antes da revisão)

- `npx tsc --noEmit` → **sem erros**.
- `npm test` (`test:phase1 && test:core`) → **a passar**; suite `core`: 44 passed, 0 failed.
- Working tree limpo após o pull.
- Versão em `package.json`: `2.31.2`.

> Conclusão rápida: o projeto compila e os testes passam. Os problemas abaixo são de **correção de lógica, consistência e manutenção**, não de build quebrado.

---

## Resumo executivo

| ID | Severidade | Título | Ficheiro principal |
|---|---|---|---|
| **P1-01** | 🔴 Alto | Bypass da proteção de camião rígido em exames (`spawnOverride`) | `src/scenes/MainScene.ts:1380`, `src/App.tsx:730-733` |
| **P1-02** | 🔴 Alto | Reparação gratuita explorável ao iniciar/cancelar exame | `src/App.tsx:730-733`, `src/scenes/MainScene.ts:1417-1420` |
| **P2-01** | 🟠 Médio | UI de concessionária desatualizada em Sandbox (compra repetível) | `src/components/DealershipModal.tsx:69-72` |
| **P2-02** | 🟠 Médio | Regressão de "god components" (`App.tsx` 3 020 linhas, `MainScene.ts` 6 316) | `src/App.tsx`, `src/scenes/MainScene.ts` |
| **P2-03** | 🟠 Médio | Arquitetura de polling a 100 ms em vez de event-driven | `src/App.tsx:460-501`, `src/components/WorldMapModal.tsx:156-161` |
| **P2-04** | 🟠 Médio | `dealershipTexts` não é destruído no shutdown da cena | `src/scenes/MainScene.ts:280, 673-730` |
| **P2-05** | 🟠 Médio | Comparador de telemetria ignora campos exibidos no HUD | `src/hooks/useGameTelemetry.ts:337-370` |
| **P3-01** | 🟡 Baixo | Especificações de camiões duplicadas e divergentes | `src/systems/SchoolTruckCatalog.ts` vs `TruckCatalog.ts` |
| **P3-02** | 🟡 Baixo | Chaves de `localStorage` duplicadas | `src/systems/ReputationSystem.ts:203-211` |
| **P3-03** | 🟡 Baixo | Atalho GPS no mesmo segmento ignora sentido único | `src/systems/GpsSystem.ts:804-813` |
| **P3-04** | 🟡 Baixo | Uso de `any` / casts inseguros (~30 ocorrências) | vários |
| **P3-05** | 🟡 Baixo | Constante mágica `0.016` na sincronização de velocidade | `src/systems/TrafficSystem.ts:739` |
| **P3-06** | 🟡 Baixo | Atalhos de teclado não ignoram `<select>` | `src/App.tsx:387-390` |
| **P3-07** | 🟡 Baixo | `startExam` sobrescreve exame ativo sem confirmação | `src/systems/LicenseSystem.ts:246-272` |
| **P3-08** | 🟡 Baixo | `handleStartExam` arranca exame mesmo com cena nula | `src/App.tsx:708-735` |
| **P3-09** | 🟡 Baixo | Missões personalizadas ignoram validação de hub | `src/scenes/MainScene.ts:2618-2628` |

---

## P1 — Alto

### P1-01 — Bypass da proteção de camião rígido em exames

**Ficheiros:**
- `src/scenes/MainScene.ts:1380` (guarda)
- `src/App.tsx:730-733` (chamada com `spawnOverride`)

**Código atual:**

```ts
// MainScene.spawnVehicleRig
if (configType !== 'solo' && this.truck?.isRigid && !options.spawnOverride) {
  configType = 'solo';
  this.setCouplingNotice('Camião rígido não possui quinta-roda para semi-reboques', 'blocked');
}
```

```ts
// App.handleStartExam
scene.spawnVehicleRig(lic.exam.vehicleType, {
  repair: true,
  spawnOverride: schoolSpawn ?? undefined,
});
```

**Problema:**
O objetivo original de `spawnOverride` é reposicionar o rig no pátio da escola. Porém a guarda de camião rígido foi escrita como `!options.spawnOverride`, o que significa que **qualquer** spawn com override desativa a proteção. Como `handleStartExam` passa sempre `spawnOverride`, um jogador com camião rígido (ex.: `tipper_6x4`, `isRigid: true`) consegue iniciar um exame C/CE/H/X e receber um semi-reboque acoplado — combinação fisicamente impossível.

**Impacto:**
- Quebra da regra de negócio central (rígido não reboca semi-reboque).
- Exames CE/H/X ficam completáveis com o veículo errado, corrompendo a progressão.
- Pode mascarar bugs de física (kingpin sem quinta-roda real).

**Solução proposta:**
Separar as duas responsabilidades: `spawnOverride` só deve controlar **posição**, nunca a compatibilidade do rig. A guarda deve considerar o *tipo de exame* e não a presença de override.

```ts
public spawnVehicleRig(
  configType: VehicleConfigType,
  options: { repair?: boolean; spawnOverride?: { x: number; y: number; angle: number }; allowRigidWithTrailer?: boolean } = {},
) {
  const rigidBlocked = configType !== 'solo' && this.truck?.isRigid && !options.allowRigidWithTrailer;
  if (rigidBlocked) {
    configType = 'solo';
    this.setCouplingNotice('Camião rígido não possui quinta-roda para semi-reboques', 'blocked');
  }
  ...
}
```

E em `App.handleStartExam`, ou bem se valida antes (bloquear exame se `truck.isRigid` e `exam.vehicleType !== 'solo'`), ou bem se passa `allowRigidWithTrailer` apenas quando o exame é genuinamente de rígido. Recomenda-se **bloquear antes de arrancar** e mostrar toast:

```ts
const truckIsRigid = scene?.truck?.isRigid ?? telemetry.isRigidTruck;
if (truckIsRigid && lic.exam.vehicleType !== 'solo') {
  addToast('Este exame requer um camião com quinta-roda. Troque de veículo na garagem.', 'blocked', 3800);
  return;
}
```

**Critérios de aceitação:**
- [ ] Iniciar exame CE/H/X com camião rígido ativo é bloqueado com mensagem clara.
- [ ] `spawnOverride` deixa de afetar a decisão de compatibilidade.
- [ ] Teste unitário/simulado: `spawnVehicleRig('semi_trailer', { spawnOverride })` com `truck.isRigid === true` resulta em `configType === 'solo'`.

---

### P1-02 — Reparação gratuita explorável ao iniciar/cancelar exame

**Ficheiros:**
- `src/App.tsx:730-733`
- `src/scenes/MainScene.ts:1417-1420`

**Código atual:**

```ts
// MainScene.spawnVehicleRig
// H3: never grant free repair during normal rig switches (only when explicitly requested, e.g. exam start)
if (options.repair) {
  this.truck.repairToFull();
}
```

```ts
// App.handleStartExam
scene.spawnVehicleRig(lic.exam.vehicleType, { repair: true, spawnOverride: ... });
```

**Problema:**
`spawnVehicleRig` reutiliza `this.truck` se já existir (`if (!this.truck) { ... } else { this.truck.setPosition(...) }`), pelo que `repairToFull()` repara o **camião real do jogador**. O exame pode ser cancelado imediatamente (`LicenseSystem.cancelExam()`), mas a reparação permanece. Isto permite reparar o rig de graça sem passar pela oficina.

**Impacto:**
- Exploit económico direto (contorna custos de reparação / `EconomyMath`).
- Invalida a economia de carreira e a integridade de saves.

**Solução proposta (escolher uma):**
1. **Preferida — não reparar o veículo do jogador.** Se o exame deve usar um veículo limpo, criar um rig de exame separado ou guardar/restaurar o estado de dano:

```ts
const damageSnapshot = this.truck.getDamageState(); // ou equivalente
...
// ao cancelar/terminar exame
this.truck.restoreDamageState(damageSnapshot);
```

2. **Alternativa mínima** — debitar o custo de reparação ao iniciar o exame e reembolsar ao cancelar; ou simplesmente remover `repair: true` e aceitar que o exame decorre com o estado atual do camião (mais realista).

**Critérios de aceitação:**
- [ ] Iniciar e cancelar um exame não altera o estado de dano do camião do jogador.
- [ ] Nenhuma reparação gratuita é possível via fluxo de exame.
- [ ] Teste: danificar o camião, iniciar+cancelar exame, verificar que o dano é idêntico.

---

## P2 — Médio

### P2-01 — UI de concessionária desatualizada em Sandbox

**Ficheiro:** `src/components/DealershipModal.tsx:69-72`

```ts
const fleet = useMemo(
  () => (open ? repSys.getFleet() : []),
  [open, gameMode, activeTruckId, hubReputation, money],
);
```

**Problema:**
O `useMemo` não se inscreve no `ReputationSystem` (não há `subscribe`/versão de estado). Em Sandbox, comprar "Comprar p/ Frota" altera a frota mas **não** altera `money` nem `activeTruckId`, pelo que nenhuma dependência muda e o cartão continua a mostrar "Disponível". O utilizador pode clicar repetidamente. A cena é idempotente (não duplica), mas a UI mente e gera cliques inúteis.

**Impacto:**
- UX confusa; falsa sensação de compra falhada.
- Possível duplicação de toasts/notificações.

**Solução proposta:**
Subscrever o sistema de reputação e usar um contador de versão como dependência:

```ts
const [fleetVersion, setFleetVersion] = useState(0);
useEffect(() => ReputationSystem.getInstance().subscribe(() => setFleetVersion(v => v + 1)), []);

const fleet = useMemo(
  () => (open ? repSys.getFleet() : []),
  [open, fleetVersion],
);
```

Se `ReputationSystem` não tiver `subscribe`, adicionar (padrão já usado por `GarageSystem` em `WorldMapModal`).

**Critérios de aceitação:**
- [ ] Comprar em Sandbox atualiza imediatamente o cartão para "Na frota".
- [ ] Botão fica desativado após compra.
- [ ] Sem loops de render (comparar contagem de renders).

---

### P2-02 — Regressão de "god components"

**Ficheiros:** `src/App.tsx` (3 020 linhas), `src/scenes/MainScene.ts` (6 316 linhas).

**Problema:**
O `CODE_REVIEW_REPORT.md` anterior afirma que `App.tsx` tem ~300 linhas e é apenas orquestração, e que `MainScene` foi reduzido. O código atual contradiz isso: `App.tsx` voltou a acumular lógica de exame, economia, teclado, modais e polling; `MainScene` concentra mundo, física, missões, exames, concessionárias e render.

**Impacto:**
- Difícil testar, revisar e evitar regressões (ex.: P1-01 e P1-02 vivem exatamente nesta concentração).
- Aumenta risco de merges conflituosos.

**Solução proposta (incremental, sem big-bang):**
1. Extrair de `App.tsx`: `useExamLauncher`, `useKeyboardShortcuts`, `useSceneBridge` (polling → eventos).
2. Extrair de `MainScene`: `DealershipController`, `ExamController` (já existe parcialmente), `MissionController`.
3. Atualizar `CODE_REVIEW_REPORT.md` para refletir o tamanho real (ver secção "Discrepância").

**Critérios de aceitação:**
- [ ] Pelo menos um hook/controlador extraído com testes.
- [ ] `App.tsx` < 2 000 linhas como meta intermédia.
- [ ] Nenhuma regressão em `npm test` / `tsc`.

---

### P2-03 — Arquitetura de polling a 100 ms

**Ficheiros:** `src/App.tsx:460-501`, `src/components/WorldMapModal.tsx:156-161`

```ts
const interval = setInterval(() => {
  const scene = getMainScene();
  ...
  if (hasTelemetryChanged(lastTelemetrySnap, t)) { ... }
  ...
}, 100);
```

```ts
const id = window.setInterval(() => setWeatherTick(t => t + 1), 600);
```

**Problema:**
O `CODE_REVIEW_REPORT.md` descreve telemetria como "event-driven", mas a implementação faz polling a 10 Hz. Isto:
- executa `hasTelemetryChanged` + `cloneTelemetrySnapshot` 10×/s mesmo sem alterações;
- reanexa listeners de eventos comparando `attachedSchoolScene`;
- provoca re-renders de React desnecessários.

**Impacto:**
- CPU/bateria em dispositivos fracos.
- Jank em mobile; difícil de escalar.

**Solução proposta:**
- `MainScene` emite `telemetry-changed` (ou usa um `EventEmitter`/store) apenas quando os valores mudam; `App` subscreve.
- Para o mapa, `WeatherSystem` deve notificar `cells-changed` em vez de tick de 600 ms.
- Manter o polling apenas como *fallback* de baixa frequência (ex.: 500 ms) atrás de flag.

**Critérios de aceitação:**
- [ ] Sem `setInterval(100)` no caminho crítico.
- [ ] Telemetria atualiza via evento em ≤ 1 frame após mudança.
- [ ] Medir CPU idle antes/depois (DevTools Performance).

---

### P2-04 — `dealershipTexts` não é destruído no shutdown

**Ficheiro:** `src/scenes/MainScene.ts:280, 673-730`

O loop de shutdown destrói `drivingSchoolTexts` (linhas 714-717) e `hubDispatchTexts` (718-721), mas **não** `dealershipTexts`:

```ts
for (const txt of this.drivingSchoolTexts.values()) txt.destroy();
this.drivingSchoolTexts.clear();
for (const txt of this.hubDispatchTexts.values()) txt.destroy();
this.hubDispatchTexts.clear();
// falta dealershipTexts
```

**Problema:**
`dealershipTexts` (definido na linha 280 e povoado em 1289-1311) fica pendurado no shutdown. Em hot-reload/re-enter da cena, os `Text` antigos podem sobreviver e duplicar/renderizar por cima.

**Impacto:**
- Memory leak ligeiro; labels duplicados após reinício de cena.
- Inconsistência com o padrão de limpeza adotado.

**Solução proposta:**

```ts
for (const txt of this.dealershipTexts.values()) txt.destroy();
this.dealershipTexts.clear();
```

**Critérios de aceitação:**
- [ ] Entrar e sair da cena N vezes não deixa `Text` órfãos.
- [ ] `dealershipTexts.size === 0` após shutdown.

---

### P2-05 — Comparador de telemetria ignora campos exibidos no HUD

**Ficheiro:** `src/hooks/useGameTelemetry.ts:337-370`

O comparador de `examNavTarget` verifica `licenseId`, `phase`, `colorHex`, `distPx`, `targetHubName`, mas **não**:
- `examTitle`
- `maxCollisions`
- `requireReverse`
- `trailerLabel`

Todos são lidos em `GameHUD.tsx` (linhas 424-467). O comparador de `gps` também não verifica `etaSec`.

**Problema:**
Se apenas um destes campos mudar (ex.: `requireReverse` passa a `true`, ou `etaSec` atualiza), `hasTelemetryChanged` devolve `false` e o HUD fica com dados obsoletos até outra mudança.

**Impacto:**
- HUD pode mostrar instruções erradas durante exames (ex.: não pedir marcha-atrás).
- ETA do GPS "congela".

**Solução proposta:**
Adicionar as comparações:

```ts
penav.examTitle !== nenav.examTitle ||
penav.maxCollisions !== nenav.maxCollisions ||
penav.requireReverse !== nenav.requireReverse ||
penav.trailerLabel !== nenav.trailerLabel
```

e, para GPS, `pgps.etaSec !== ngps.etaSec` (ou arredondado, ex.: `Math.round(pgps.etaSec) !== Math.round(ngps.etaSec)`).

**Critérios de aceitação:**
- [ ] Teste unitário de `hasTelemetryChanged` cobre cada campo.
- [ ] Alterar `requireReverse` provoca re-render do HUD.

---

## P3 — Baixo

### P3-01 — Especificações de camiões duplicadas e divergentes

**Ficheiros:** `src/systems/SchoolTruckCatalog.ts` vs `src/systems/TruckCatalog.ts`

Ambos definem `school_rigid_4x2`, `tipper_6x4`, `flatbed_crane_6x2`, `concrete_mixer_8x4`, `american_longnose_6x4` com valores divergentes. Exemplo `school_rigid_4x2`:

| Campo | `SchoolTruckCatalog` | `TruckCatalog` |
|---|---|---|
| `width` | 44 | 38 |
| `length` | 118 | 102 |
| `maxForwardSpeed` | 9.0 | 184 |
| `maxReverseSpeed` | 3.8 | 50 |
| `engineAccel` | 0.25 | 56 |
| `brakeForce` | 0.42 | 162 |
| `fuelCapacityL` | 340 | 440 |

**Problema:**
`SchoolTruckCatalog` só é usado em `src/world/WorldObjects.ts:7112` (`getSchoolTruckSpec`) para cores de fallback. Os valores de física divergentes são uma armadilha: qualquer uso futuro para spawn/physica dará comportamento errado (unidades diferentes: px/frame vs km/h).

**Solução proposta:**
- Reduzir `SchoolTruckCatalog` a um mapa de *apresentação* (cores, sprite, nome) e derivar dimensões/física de `TruckCatalog` por `id`.
- Ou marcar explicitamente `SchoolTruckCatalog` como "display-only" com tipo que não exponha campos de física.

**Critérios de aceitação:**
- [ ] Uma única fonte de verdade para dimensões/física.
- [ ] `WorldObjects` continua a compilar e a usar apenas campos de display.

---

### P3-02 — Chaves de `localStorage` duplicadas

**Ficheiros:** `src/systems/ReputationSystem.ts:203-211`, `src/systems/SaveManager.ts:12-24`

`ReputationSystem` redefine literais (`rigmaster_hubReputation`, `rigmaster_economy`, …) que já existem em `SAVE_KEYS`.

**Solução proposta:** importar `SAVE_KEYS` e usar `SAVE_KEYS.economy`, etc. Elimina risco de divergência (ex.: mudar prefixo num sítio e não no outro).

**Critérios de aceitação:**
- [ ] Nenhum literal `rigmaster_*` fora de `SaveManager`.
- [ ] Testes de save/load passam.

---

### P3-03 — Atalho GPS no mesmo segmento ignora sentido único

**Ficheiro:** `src/systems/GpsSystem.ts:804-813`

```ts
if (startAttach[0].segIndex === goalAttach[0].segIndex) {
  const seg = this.graphSegments[startAttach[0].segIndex];
  sameSegBest = [ ... startAttach[0] → goalAttach[0] ... ];
}
```

**Problema:** o atalho liga as duas projeções sem verificar `seg.oneWay` nem a direção de travel. Num segmento de sentido único, pode gerar uma rota que "anda para trás".

**Solução proposta:** validar a ordem das projeções ao longo do segmento e, se `seg.oneWay`, só aceitar o atalho quando `t_start <= t_goal` (ou o equivalente na parametrização usada). Caso contrário, cair no A*.

**Critérios de aceitação:**
- [ ] Teste com segmento one-way e pontos invertidos não devolve atalho inválido.
- [ ] Rota continua correta em segmentos bidirecionais.

---

### P3-04 — Uso de `any` / casts inseguros (~30 ocorrências)

Distribuição:

| Ficheiro | Ocorrências |
|---|---|
| `src/world/World.ts` | 11 |
| `src/scenes/MainScene.ts` | 6 |
| `src/systems/RoadNetwork.ts` | 5 |
| `src/entities/Trailer.ts` | 4 |
| `src/entities/Truck.ts` | 2 |
| `src/world/WorldObjects.ts` | 1 |
| `src/scenes/EditorScene.ts` | 1 |

Exemplos notáveis: `MainScene.ts:332` (`activeLicenseExam: any`), `MainScene.ts:526` (`(window as any).__rig`), `Trailer.ts:21,349,437,472`, migração de drafts em `World.ts`.

**Solução proposta:** substituir por tipos concretos ou `unknown` + type guards. Para `window.__rig`, declarar:

```ts
declare global { interface Window { __rig?: MainScene } }
```

Para migração de saves, usar `zod`/schema ou interfaces versionadas `DraftV1 | DraftV2`.

**Critérios de aceitação:**
- [ ] `grep -rn "as any" src` reduzido a zero (ou justificado com comentário).
- [ ] `tsc --noEmit` continua limpo.

---

### P3-05 — Constante mágica `0.016` na sincronização de velocidade

**Ficheiro:** `src/systems/TrafficSystem.ts:739`

```ts
this.scene.matter.body.setVelocity(v.body, { x: v.vx * 0.016, y: v.vy * 0.016 });
```

**Problema:** assume 60 FPS fixos. Com `dt` variável, a velocidade relativa (usada pelo `DamageSystem`) fica errada, afetando dano em colisões.

**Solução proposta:** passar `dt` para `syncVehicleHandles` e usar `v.vx * dt`, ou usar `v.vx` diretamente se as unidades já forem por passo.

**Critérios de aceitação:**
- [ ] Colisões a 30 FPS e 144 FPS produzem dano comparável.

---

### P3-06 — Atalhos de teclado não ignoram `<select>`

**Ficheiro:** `src/App.tsx:387-390`

```ts
if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
```

**Problema:** com um `<select>` focado (ex.: filtros de modais), premir `M`/`G` abre/fecha o mapa. Inconsistente com `isDomInput` em `App.tsx:554-560`.

**Solução proposta:** reutilizar `isDomInput(target)` (que deve incluir `SELECT` e `BUTTON` conforme necessário) em vez da condição inline.

**Critérios de aceitação:**
- [ ] `M`/`G` não disparam com `<select>` focado.
- [ ] Comportamento inalterado fora de inputs.

---

### P3-07 — `startExam` sobrescreve exame ativo sem confirmação

**Ficheiro:** `src/systems/LicenseSystem.ts:246-272`

**Problema:** chamar `startExam` com um exame já ativo substitui `activeExamStatus` sem cleanup nem confirmação, perdendo progresso.

**Solução proposta:** guardar no início:

```ts
if (this.activeExamStatus.active) {
  return { ok: false, reason: 'exam-already-active' };
}
```

e tratar o resultado no chamador com toast.

**Critérios de aceitação:**
- [ ] Não é possível iniciar dois exames sem cancelar o primeiro.
- [ ] Chamador mostra mensagem adequada.

---

### P3-08 — `handleStartExam` arranca exame mesmo com cena nula

**Ficheiro:** `src/App.tsx:708-735`

```ts
licSys.startExam(licenseId);
...
if (lic && scene) { ... }
```

Se `scene` for `null`, o exame fica `active` mas nenhum rig é spawnado; o temporizador corre e o exame falha sem o jogador poder agir.

**Solução proposta:** validar `scene` antes de `startExam`:

```ts
if (!scene) { addToast('A cena ainda não está pronta. Tente novamente.', 'blocked'); return; }
```

**Critérios de aceitação:**
- [ ] Sem cena, nenhum exame é iniciado.
- [ ] Toast informativo apresentado.

---

### P3-09 — Missões personalizadas ignoram validação de hub

**Ficheiro:** `src/scenes/MainScene.ts:2618-2628`

```ts
const tpl = this.missionSystem.getAllTemplates().find(t => t.id === missionId);
if (tpl && this.nearbyHubDispatch?.hubId !== tpl.originHub) { ... }
```

**Problema:** missões personalizadas/do editor não estão em `getAllTemplates()`, logo `tpl` é `undefined` e a validação de proximidade do hub é saltada — podem ser aceites de qualquer ponto do mapa.

**Solução proposta:** obter o `originHub` a partir da definição da missão (não apenas do template) e aplicar a mesma validação; ou bloquear explicitamente missões custom em modo carreira.

**Critérios de aceitação:**
- [ ] Missão custom só é aceite no hub de origem (ou é explicitamente isenta, com regra documentada).

---

## Observações positivas

- **`EconomyMath.ts`, `TrafficMath.ts`, `GpsSystem.ts`, `ExamDockPlacement.ts`** estão bem estruturados, com funções puras e cobertura de testes.
- **`Trailer`** faz cleanup correto do router de colisões em `destroy()` (`Trailer.ts:1256-1271`).
- **`TrafficSystem.destroy()`** remove os listeners (`TrafficSystem.ts:2005-2017`).
- **`MinimapScene`** limpa texturas e listeners no shutdown.
- **`SaveManager`** persiste e valida a chave de economia; schema versionado presente.
- **`vite.config.ts`** adiciona fast-path para `/assets/*` com `max-age=3600` e proteção contra path traversal — correto.
- **`hasExamChanged`** já compara `reversedDuringExam` e campos de dock (bom).

## Otimizações menores (não bloqueantes)

- `TrafficSystem` faz varrimentos O(n²), mas com máximo ~32 veículos é aceitável; monitorizar se o limite subir.
- `MinimapScene.redrawBase` é custoso em mudanças de versão do mundo; considerar cache por chunks.
- `GpsSystem.analyzeGuidance` aloca arrays por tick; reutilizar buffers se o profiling mostrar pressão de GC.

---

## Discrepância com `CODE_REVIEW_REPORT.md`

O relatório existente (datado de 2026-11-27) está **desatualizado**:

| Afirmação no relatório | Realidade em `9786aca` |
|---|---|
| `App.tsx` ~300 linhas, só orquestração | 3 020 linhas, com lógica de exame/economia/teclado |
| `MainScene.ts` ~2 300 linhas | 6 316 linhas |
| Telemetria "event-driven" | Polling `setInterval(100)` em `App.tsx:460` |
| Refactor `1602e25` resolveu problemas críticos | P1-01/P1-02 são regressões/falhas atuais |

Recomenda-se arquivar o relatório antigo e usar este como referência atual, ou atualizar o antigo com uma nota de "superseded by `CODE_REVIEW_2026-11-29.md`".

---

## Checklist para o próximo agente de IA

Ordem sugerida de execução (do maior risco para o menor):

- [ ] **P1-01** Corrigir bypass de rígido: desacoplar `spawnOverride` da guarda; bloquear exame incompatível em `App.handleStartExam`. Adicionar teste.
- [ ] **P1-02** Eliminar reparação gratuita: remover `repair: true` do fluxo de exame ou snapshot/restore de dano. Adicionar teste.
- [ ] **P2-01** Subscrever `ReputationSystem` em `DealershipModal` e usar versão como dependência do `useMemo`.
- [ ] **P2-04** Adicionar `dealershipTexts` ao loop de shutdown.
- [ ] **P2-05** Completar comparadores de `examNavTarget` e `gps.etaSec` + testes.
- [ ] **P3-02** Unificar chaves de storage via `SAVE_KEYS`.
- [ ] **P3-03** Validar sentido único no atalho de mesmo segmento do GPS + teste.
- [ ] **P3-06** Reutilizar `isDomInput` nos atalhos de teclado.
- [ ] **P3-07/P3-08** Guards de exame ativo e de cena nula.
- [ ] **P2-02/P2-03** Refactor incremental (hooks/controladores + eventos) — PRs separados.
- [ ] Atualizar/arquivar `CODE_REVIEW_REPORT.md`.

## Comandos de verificação

```bash
npx tsc --noEmit
npm test
git log --oneline -6
wc -l src/App.tsx src/scenes/MainScene.ts
grep -rn "as any\|: any\|<any>" src --include=*.ts --include=*.tsx | wc -l
```

---

*Revisão baseada no estado do repositório em `9786aca`. Não foram feitas alterações ao código-fonte; este documento é o único artefacto produzido.*
