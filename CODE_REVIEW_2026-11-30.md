# Code Review — Pull `9786aca..a25f15a` (v2.32.5)

**Repositório:** `/home/miguel/Projects/RigMaster`
**Branch:** `main` @ `a25f15a`
**Data da revisão:** 2026-11-30
**Âmbito:** commits `2b3ec73` (raycast light occlusion) e `a25f15a` (ambient lighting + roof occlusion), 12 ficheiros, +2 489 / −45.
**Substitui:** `CODE_REVIEW_2026-11-29.md` (mantém-se válido como histórico).

> **Nota de design fornecida pelo autor:** os camiões rígidos **não realizam exames** — têm missões vocacionais dedicadas. Esta regra é usada abaixo para reavaliar o achado P1-01.

---

## 1. Estado de saúde (verificado antes da revisão)

| Verificação | Resultado |
|---|---|
| `npx tsc --noEmit` | ✅ sem erros |
| `npm test` (`test:phase1` + `test:core`) | ✅ 29 + 52 = **81 testes**, 0 falhas |
| Versão | `2.32.5` |
| Working tree | apenas `CODE_REVIEW_2026-11-29.md` (untracked) |

O build está saudável. Os pontos abaixo são de **lógica, integração, desempenho e manutenção**.

---

## 2. O que entrou neste pull

- **`src/systems/LightOcclusionMath.ts`** (864 linhas) — motor puro de raycasting: extração de oclusores, grelha espacial, visibilidade radial/cone, sombras *back-face*, telhados, solver RGB que replica `DefineLights.glsl`. **8 testes unitários**.
- **`src/world/LightOcclusionSystem.ts`** (831 linhas) — renderização: atlas estático de candeeiros, mapa de sombras dinâmico `MULTIPLY 224×224`, modos `full | headlights | off`.
- **`TrafficSystem.getVehicleOccluders()`** — veículos IA como oclusores.
- **`WorldTerrain.getTreeTrunksInAABB()`** — troncos procedurais como oclusores.
- **`WorldObjects`/`WorldTerrain` `setAmbientTint()`** — telhados, copas e turbinas deixam de receber faróis e passam a seguir o ambiente do céu.
- **`MainScene`** — desacoplamento automático do atrelado ao concluir missão (`deliveredMissionTrailers`), integração do sistema de sombras e tints.
- **`App.tsx`** — seletor "Sombras 2D" em Definições.

---

## 3. Resumo executivo

### Novos achados (introduzidos neste pull)

| ID | Severidade | Título |
|---|---|---|
| **N-01** | 🟠 Médio | Mapa de sombras fica "preso" ao entrar no editor (ou sem camião) à noite |
| **N-02** | 🟠 Médio | `deliveredMissionTrailers` / atrelados entregues acumulam sem limite |
| **N-03** | 🟠 Médio | Rasterização de sombras por frame (CPU) é o novo custo crítico no modo `full` |
| **N-04** | 🟡 Baixo | Camada de viaduto (`layer 1`) não tem oclusores estáticos → sem sombras na ponte |
| **N-05** | 🟡 Baixo | Modo de sombras não é persistido se a cena ainda não existir |
| **N-06** | 🟡 Baixo | `setAmbientTint` percorre todos os sprites a cada mudança de ambiente |
| **N-07** | 🟡 Baixo | Alocações por frame em `getVehicleOccluders` e nos arrays de sombras |
| **N-08** | 🟡 Baixo | Nova chave `rigmaster_shadow_mode` fora do `SaveManager` |
| **N-09** | 🟡 Baixo | `getTreeTrunksInAABB` sem limite em floresta densa |

### Achados anteriores ainda em aberto

| ID | Severidade | Título |
|---|---|---|
| **P1-01** | 🔴 Alto | Camião rígido consegue iniciar exames com semi-reboque (bypass via `spawnOverride`) |
| **P1-02** | 🔴 Alto | Reparação gratuita explorável ao iniciar/cancelar exame |
| **P2-01** | 🟠 Médio | UI de concessionária desatualizada em Sandbox |
| **P2-02** | 🟠 Médio | God components (`App.tsx` 3 050 / `MainScene.ts` 6 547 linhas) |
| **P2-03** | 🟠 Médio | Polling a 100 ms em vez de event-driven |
| **P2-04** | 🟠 Médio | `dealershipTexts` continua sem `destroy()` no shutdown |
| **P2-05** | 🟠 Médio | Comparador de telemetria ignora campos exibidos no HUD |
| **P3-01…09** | 🟡 Baixo | Specs duplicadas, storage keys, GPS sentido único, `any`, `0.016`, `<select>`, guards de exame/cena, missões custom |

---

## 4. Novos achados — detalhe

### N-01 — Mapa de sombras fica "preso" ao entrar no editor à noite

**Ficheiro:** `src/scenes/MainScene.ts:6165-6177`

```ts
private updateWebGLLighting(snap: TimeOfDaySnapshot, cam: Phaser.Cameras.Scene2D.Camera) {
  if (this.isEditorMode || !this.truck) {
    this.setWebGLLightingActive(false);
    this.lights.setAmbientColor(0xffffff);
    this.world?.objects?.setAmbientTint(0xffffff);
    this.world?.terrain?.setAmbientTint(0xffffff);
    cam.setBackgroundColor(0x0a2338);
    this.headlightLeft?.setVisible(false);
    this.headlightRight?.setVisible(false);
    this.brakeLight?.setVisible(false);
    this.reverseLight?.setVisible(false);
    return; // ← não chama lightOcclusionSystem.hideAll()
  }
  ...
}
```

**Problema:**
O `headlightShadowImg` (imagem `MULTIPLY` a `depth 3.85`) só é escondido em `updateHeadlights()` ou no ramo `!needsWebGLLighting` (linha ~6226). Ao alternar para o editor (`toggleEditorMode()` mantém a `MainScene` viva, `MainScene.ts:3260`), este ramo retorna sem esconder a imagem. Se for de noite, o último mapa de sombras permanece visível e **escurece uma área fixa do mapa no editor** até algo o esconder. O mesmo acontece no estado `!this.truck`.

**Impacto:**
- Artefacto visual escuro/persistente no editor.
- Pode confundir o utilizador a editar ("mancha" que não desaparece).
- Não é apanhado por testes (só a matemática pura está coberta).

**Solução proposta:**

```ts
if (this.isEditorMode || !this.truck) {
  this.lightOcclusionSystem?.hideAll();   // ← adicionar
  this.setWebGLLightingActive(false);
  ...
  return;
}
```

Alternativa mais robusta: esconder também em `toggleEditorMode(true)` e no caminho de `truck` nulo.

**Critérios de aceitação:**
- [ ] Entrar no editor à noite esconde imediatamente o mapa de sombras.
- [ ] Sair do editor restaura as sombras no frame seguinte.
- [ ] Teste de integração (ou smoke Playwright) confirma que o editor não tem regiões escurecidas.

---

### N-02 — `deliveredMissionTrailers` e atrelados entregues acumulam sem limite

**Ficheiros:** `src/scenes/MainScene.ts:258, 4109-4123, 2438-2463`

```ts
// ao concluir missão:
const deliveredPup = this.pupTrailer;
const deliveredLead = this.trailer;
if (deliveredPup) { this.decoupleTrailer(true); this.deliveredMissionTrailers.push(deliveredPup); }
if (deliveredLead) { this.decoupleTrailer(false); this.deliveredMissionTrailers.push(deliveredLead); }
```

```ts
// só são removidos se colidirem (<300px) com docas da PRÓXIMA missão aceite:
for (const tr of this.deliveredMissionTrailers) {
  if (!mgr.isLoose(tr)) continue;
  ...
  const blocksDock = docksToKeepClear.some(d => dist(tr, d) < 300);
  if (blocksDock) mgr.removeLoose(tr);
  ...
}
```

**Problema:**
Cada entrega deixa 1–2 atrelados estáticos no mundo (intencional), mas só são destruídos quando o jogador aceita uma missão cujas docas ficam a <300 px. Ao encadear missões em hubs diferentes (ou ao passear livremente), `TrailerManager.loose` e `deliveredMissionTrailers` crescem indefinidamente. Cada `Trailer` mantém sprite, corpo Matter estático e listeners.

**Impacto:**
- Crescimento de memória e de objetos de render/Matter ao longo de sessões longas.
- Piora o custo de `clearDeliveredTrailersBlockingDocks` (O(n) por aceitação) e de loops sobre `loose` (minimapa, oclusores, raios).
- Sensação de mapa "entulhado" de reboques entregues.

**Solução proposta:**
1. **Cap + reciclagem:** manter no máximo N (ex.: 8) atrelados entregues; acima disso, remover os mais antigos com `mgr.removeLoose`.
2. **Idade máxima:** registar `deliveredAtMs` e remover após, por exemplo, 10 minutos de jogo.
3. **Remoção ao sair do hub:** quando o jogador se afasta >X px do local de entrega por Y segundos, reciclar.
4. Garantir que `TrailerManager.rebuild()` também limpa `deliveredMissionTrailers` (hoje ficam referências mortas, tratadas por `isLoose` mas sem limpeza explícita).

**Critérios de aceitação:**
- [ ] Após 20 entregas seguidas, `TrailerManager.loose.length` fica abaixo de um limite definido.
- [ ] Nenhum atrelado entregue bloqueia uma doca futura.
- [ ] Sem fugas de memória em sessão longa (verificar contagem de objetos Phaser/Matter).

---

### N-03 — Rasterização de sombras por frame é o novo custo crítico no modo `full`

**Ficheiros:** `src/world/LightOcclusionSystem.ts:660-800`, `src/scenes/MainScene.ts:6264-6452`

Por frame, no modo `full` com faróis ligados, o sistema:
1. consulta a grelha espacial;
2. calcula polígonos de sombra por emissor (`computeConeShadowPolygons`, O(candidatos × arestas));
3. desenha as sombras num canvas (`shadowBlur`);
4. faz **`getImageData(0,0,224,224)`** (readback de 200 KB);
5. percorre **50 176 pixéis em JS**, avaliando `evalPhaserConePower` até 2× por pixel;
6. faz `putImageData` + `refresh()` (upload de textura).

**Problema:**
- `getImageData` + loop de 50 k pixéis é caro (tipicamente 1–4 ms por frame num portátil; mais em mobile).
- O modo `full` é o **default persistido**, pelo que todos os jogadores pagam este custo, mesmo em dispositivos fracos.
- `computeConeShadowPolygons` recebe, além dos estáticos, todos os veículos IA próximos, atrelados soltos, camiões estacionados e **troncos procedurais** num raio até ~960 px — em floresta densa são centenas de candidatos.

**Impacto:**
- Queda de FPS em mobile/low-end; frame time instável perto de florestas e trânsito.
- Bateria/CPU.

**Solução proposta (por ordem de custo/benefício):**
1. **Dirty-check do mapa de sombras:** só recalcular quando o conjunto de oclusores ou os emissores mudar de forma percetível (posição > alguns px, ângulo > epsilon, conjunto de candidatos alterado). Em estrada aberta, reutilizar a textura.
2. **Reduzir resolução adaptativamente:** `SHADOW_TEX_SIZE` 224 → 160/128 em mobile, ou modo "auto".
3. **Limitar candidatos:** cap de troncos/veículos por frame (ex.: 64 mais próximos) e/ou usar o raio real do cone.
4. **Evitar `getImageData` por frame:** desenhar a máscara diretamente num `CanvasTexture` e usar `refresh()` só quando mudar (Phaser já mantém o canvas).
5. Médio prazo: mover o solver para um shader WebGL.

**Critérios de aceitação:**
- [ ] Medir frame time com/sem oclusão numa cena de floresta + trânsito.
- [ ] Modo `full` mantém ≥ 55 FPS num dispositivo de referência mobile.
- [ ] Sem novo GC por frame (buffers reutilizados).

---

### N-04 — Camada de viaduto (`layer 1`) não recebe oclusores estáticos

**Ficheiro:** `src/world/LightOcclusionSystem.ts:617-620`

```ts
const candidates: OccluderPolygon[] =
  vehicleLayer === 0
    ? querySpatialOccluderGrid(this.spatialGrid, boxLeft, boxTop, boxLeft + boxSize, boxTop + boxSize)
    : [];
```

**Problema:**
Na camada 1 (ponte/viaduto), `candidates` é sempre vazio. Como `MainScene` só adiciona oclusores dinâmicos quando `truck.layer === 0` (`MainScene.ts:6398+`), a ponte **não projeta qualquer sombra** — nem de guarda-corpos, nem de estruturas da própria ponte. Isto contradiz a documentação (`agents.md`: "suporte completo a camadas de viaduto `layer 0 / layer 1`").

**Impacto:**
- Inconsistência visual entre piso e viaduto.
- A documentação promete algo que o código não faz.

**Solução proposta:**
- Indexar os oclusores estáticos por camada (`objects.objects` já devem ter `layer`/`elevation`; caso não tenham, derivar da `RoadNetwork`).
- Passar `layer` a `querySpatialOccluderGrid` ou filtrar por uma propriedade `layer` no `OccluderPolygon`.
- Alternativa mínima: documentar que o viaduto não tem sombras estáticas e remover a promessa.

**Critérios de aceitação:**
- [ ] Faróis na ponte projetam sombras de estruturas da ponte.
- [ ] Edifícios ao nível do solo não projetam sombras sobre a ponte.

---

### N-05 — Modo de sombras não é persistido se a cena não existir

**Ficheiros:** `src/App.tsx:672-686`, `src/world/LightOcclusionSystem.ts:110-120`

```ts
const handleCycleShadowMode = () => {
  const next = ...;
  setShadowMode(next);
  const scene = getMainScene();
  if (scene) scene.setShadowMode(next); // saveShadowMode só acontece aqui
  addToast(label, 'info', 2200);
};
```

**Problema:**
`saveShadowMode()` é chamado dentro de `LightOcclusionSystem.setMode()`. Se `getMainScene()` for `null` (boot/loading ou cena destruída), o estado React muda e o toast aparece, mas **nada é persistido** e a cena futura carrega o modo antigo. UI e comportamento divergem.

**Solução proposta:** persistir diretamente no handler:

```ts
import { saveShadowMode } from './world/LightOcclusionSystem';
...
saveShadowMode(next);
if (scene) scene.setShadowMode(next);
```

Ou expor `setShadowMode` na cena com fallback de persistência e chamar sempre.

**Critérios de aceitação:**
- [ ] Alternar o modo antes da cena carregar persiste após reload.
- [ ] Estado da UI, `localStorage` e cena ficam sempre iguais.

---

### N-06 — `setAmbientTint` percorre todos os sprites a cada mudança de ambiente

**Ficheiros:** `src/world/WorldObjects.ts:675-690`, `src/world/WorldTerrain.ts:247-260`, chamadas em `MainScene.ts:6240-6241`

```ts
public setAmbientTint(ambientHex: number) {
  if (this.ambientTint === ambientHex) return;
  this.ambientTint = ambientHex;
  for (const pair of this.turbineSprites.values()) pair.rotor.setTint(ambientHex);
  for (const pair of this.gasCanopySprites.values()) pair.roof.setTint(ambientHex);
  for (const entry of this.pineCanopySprites.values()) entry.canopy.setTint(ambientHex);
}
```

**Problema:**
`ambientHex` é recalculado por frame e, ao amanhecer/anoitecer (e durante relâmpagos), muda com frequência. Cada mudança percorre **todos** os sprites de copas/telhados/turbinas carregados. O early-return só ajuda quando o valor é idêntico.

**Impacto:**
- Picos de CPU durante transições de hora do dia.
- `setTint` em muitos `Image` tem custo de atualização de estado.

**Solução proposta:**
- Quantizar o tint (ex.: componentes a passos de 4/255) para reduzir mudanças.
- Aplicar tint via um container/`setTintFill` único, ou só aos sprites visíveis na câmara.
- Atualizar no máximo a cada N ms (ex.: 200 ms).

**Critérios de aceitação:**
- [ ] Transição dia→noite sem picos > 1 ms atribuíveis a `setAmbientTint`.
- [ ] Sem mudança visual percetível.

---

### N-07 — Alocações por frame nos oclusores dinâmicos

**Ficheiros:** `src/systems/TrafficSystem.ts:303-330`, `src/scenes/MainScene.ts:6292, 6353-6452`

`getVehicleOccluders` cria um novo array e um objeto por veículo; `MainScene` cria `dynamicOccluders`, `circleOccluders`, `rayEmitters` e, no sistema, `candidates`/`compiled`/`perEmitterShadows` por frame. O changelog fala em "zero per-frame GC", mas há alocações.

**Solução proposta:** reutilizar buffers/arrays ao nível do sistema (limpar com `.length = 0`), e preencher objetos mutáveis em vez de literais.

**Critérios de aceitação:**
- [ ] Perfil de memória estável (sem dentes de serra) com sombras ligadas.
- [ ] Nenhuma regressão funcional.

---

### N-08 — Nova chave de storage fora do `SaveManager`

**Ficheiros:** `src/world/LightOcclusionSystem.ts:26`, `src/systems/SaveManager.ts:12-24`

`SHADOW_MODE_STORAGE_KEY = 'rigmaster_shadow_mode'` é mais um literal fora de `SAVE_KEYS` (já havia `ReputationSystem` a duplicar chaves). Não é um save de progressão, mas agrava a dispersão.

**Solução proposta:** centralizar preferências em `SaveManager`/`PREFERENCES_KEYS` (ou pelo menos importar a constante).

**Critérios de aceitação:**
- [ ] Uma única lista de chaves `rigmaster_*`.
- [ ] Teste de persistência do modo de sombras.

---

### N-09 — `getTreeTrunksInAABB` sem limite em floresta densa

**Ficheiro:** `src/world/WorldTerrain.ts:556-580`

O AABB tem até `(radius + 240) * 2` de lado (≈1 920 px) e devolve **todos** os troncos. Em floresta densa pode devolver centenas, todos convertidos em polígonos e testados por emissor.

**Solução proposta:** limitar aos N troncos mais próximos do camião (ex.: 48), ou só aos que intersectam o cone (teste angular barato antes de criar o polígono).

**Critérios de aceitação:**
- [ ] Número de oclusores de troncos por frame tem teto.
- [ ] Sem perda visual percetível em florestas.

---

## 5. Achados anteriores — reavaliação e linhas atualizadas

### P1-01 — Bypass do camião rígido em exames (reforçado pela regra de design)

**Ficheiros:** `src/scenes/MainScene.ts:1396`, `src/App.tsx:726-751`

```ts
if (configType !== 'solo' && this.truck?.isRigid && !options.spawnOverride) { ... }
```

```ts
scene.spawnVehicleRig(lic.exam.vehicleType, { repair: true, spawnOverride: schoolSpawn ?? undefined });
```

**Reavaliação com a regra "rígidos não fazem exames":**
O problema deixa de ser "o exame devia usar um rígido" e passa a ser: **um camião rígido não devia sequer iniciar estes exames**. Todos os exames (`C`, `CE`, `H`, `X`) usam atrelado (`standard`, `long_cargo`, `bitrem`, `fragile_glass`) — `LicenseSystem.ts:119-220`. O `spawnOverride` desativa a única proteção que impedia anexar semi-reboque a um rígido.

**Solução recomendada (alinhada com o design):**
Bloquear o arranque do exame se o veículo ativo for rígido, com mensagem a indicar as missões vocacionais:

```ts
// App.handleStartExam, antes de licSys.startExam(...)
const truckIsRigid = scene?.truck?.isRigid ?? telemetry.isRigidTruck;
if (truckIsRigid) {
  addToast('Camiões rígidos não realizam exames. Complete missões vocacionais ou troque para um trator.', 'blocked', 3800);
  return;
}
```

E, no `MainScene`, desacoplar `spawnOverride` da compatibilidade (a guarda deve depender só de `configType`/`isRigid`), para que futuros chamadores não reintroduzam o bypass.

**Critérios de aceitação:**
- [ ] Com rígido ativo, nenhum exame inicia (nem por UI, nem por chamada direta).
- [ ] `spawnOverride` deixa de influenciar a compatibilidade.
- [ ] Teste: `spawnVehicleRig('semi_trailer', { spawnOverride })` com `truck.isRigid` → `solo`.

---

### P1-02 — Reparação gratuita ao iniciar/cancelar exame

**Ficheiros:** `src/App.tsx:749-751`, `src/scenes/MainScene.ts:1434`

`spawnVehicleRig` reutiliza `this.truck` e `repair: true` chama `repairToFull()` no camião real. Cancelar o exame mantém a reparação → exploit económico.

**Solução:** remover `repair: true` do fluxo de exame (o exame deve decorrer com o estado atual), ou guardar/restaurar o snapshot de dano ao cancelar. Ver detalhe em `CODE_REVIEW_2026-11-29.md`.

**Critérios de aceitação:**
- [ ] Iniciar+cancelar exame não altera o dano do camião.
- [ ] Nenhuma reparação gratuita pelo fluxo de exame.

---

### P2-01 — UI de concessionária desatualizada em Sandbox

**Ficheiro:** `src/components/DealershipModal.tsx:69-72` (inalterado)

`fleet` continua num `useMemo` sem subscrição ao `ReputationSystem`; comprar em Sandbox não altera `money`/`activeTruckId`, logo a UI não refresca. Solução: contador de versão com `subscribe`.

**Critérios de aceitação:** cartão passa a "Na frota" imediatamente; botão desativado.

---

### P2-02 — God components (números atualizados)

- `src/App.tsx`: **3 050 linhas**
- `src/scenes/MainScene.ts`: **6 547 linhas**

O `CODE_REVIEW_REPORT.md` antigo continua a afirmar ~300 linhas. Este pull adiciona mais integração de render/iluminação ao `MainScene`. Recomenda-se extrair `LightingController`/`ExamLauncher`/`KeyboardShortcuts` de forma incremental.

**Critérios de aceitação:** pelo menos um controlador extraído com teste; `MainScene` a tender para < 5 000 linhas.

---

### P2-03 — Polling a 100 ms

**Ficheiros:** `src/App.tsx:460-501`, `src/components/WorldMapModal.tsx:156-161` (inalterado)

Continua o `setInterval(100)` para telemetria e o `setInterval(600)` para o clima do mapa. Ver proposta de eventos em `CODE_REVIEW_2026-11-29.md`.

---

### P2-04 — `dealershipTexts` continua sem cleanup

**Ficheiro:** `src/scenes/MainScene.ts:291, 724-740`

O shutdown agora limpa `lightOcclusionSystem` e `deliveredMissionTrailers`, mas **continua a faltar**:

```ts
for (const txt of this.dealershipTexts.values()) txt.destroy();
this.dealershipTexts.clear();
```

Adicionar junto aos loops de `drivingSchoolTexts` (729-731) e `hubDispatchTexts` (733-735).

---

### P2-05 — Comparador de telemetria incompleto

**Ficheiro:** `src/hooks/useGameTelemetry.ts:337-370` (inalterado)

Continuam em falta `examNavTarget.examTitle`, `maxCollisions`, `requireReverse`, `trailerLabel` e `gps.etaSec`, todos exibidos no `GameHUD`. Adicionar comparações e testes.

---

### P3 — Pacote de baixa prioridade (inalterado, linhas atualizadas)

| ID | Ficheiro:linha | Nota |
|---|---|---|
| P3-01 | `SchoolTruckCatalog.ts` vs `TruckCatalog.ts` | specs duplicadas/divergentes; `SchoolTruckCatalog` só dá cores de fallback |
| P3-02 | `ReputationSystem.ts:203-211` | chaves `rigmaster_*` duplicadas de `SAVE_KEYS` |
| P3-03 | `GpsSystem.ts:804-813` | atalho de mesmo segmento ignora `oneWay` |
| P3-04 | ~30 `any` (11 `World.ts`, 6 `MainScene`, 5 `RoadNetwork`, …) | trocar por tipos/`unknown` + guards |
| P3-05 | `TrafficSystem.ts:767` | `v.vx * 0.016` com FPS variável |
| P3-06 | `App.tsx:391` | atalhos ignoram `<INPUT>/<TEXTAREA>` mas não `<SELECT>` |
| P3-07 | `LicenseSystem.ts:246-272` | `startExam` sobrescreve exame ativo |
| P3-08 | `App.tsx:726` | inicia exame com `scene === null` |
| P3-09 | `MainScene.ts:2663-2674` | missões custom saltam a validação de hub |

---

## 6. Pontos positivos deste pull

- **`LightOcclusionMath` é puro e bem testado** (8 testes dedicados: extração, grelha, radial, cone, back-face, muros longos, telhados, winding, solver RGB).
- **Boa separação** entre matemática (`systems/`) e render (`world/`).
- **Cleanup correto** de `LightOcclusionSystem` no shutdown e remoção de texturas (`destroy()`).
- **`getVehicleOccluders`** encapsula o acesso ao trânsito sem expor o array interno.
- **Tints de ambiente** para telhados/copas/turbinas são uma boa solução para o problema de faróis a iluminar estruturas elevadas.
- **Atlas estático** evita re-raycast dos candeeiros por frame (boa decisão).
- **Testes totais subiram** de 44 → 52 no core (81 no total).
- **`WorldLightPools`** aceita o conjunto de emissores ocluídos de forma opcional e retrocompatível.

---

## 7. Discrepância com relatórios anteriores

| Afirmação antiga | Realidade em `a25f15a` |
|---|---|
| `App.tsx` ~300 linhas | 3 050 |
| `MainScene.ts` ~2 300 linhas | 6 547 |
| Telemetria event-driven | polling `setInterval(100)` |
| "Suporte completo a camadas 0/1" nas sombras | camada 1 sem oclusores estáticos (N-04) |
| "Zero per-frame GC" nas sombras | alocações por frame em vários arrays (N-07) |

Recomenda-se marcar `CODE_REVIEW_REPORT.md` (2026-11-27) e `CODE_REVIEW_2026-11-29.md` como históricos e usar este documento como referência atual.

---

## 8. Triagem Verificada & Tracking de Execução

> **Triagem realizada contra o código atual (`2026-11-30`):** cada achado foi verificado diretamente no código-fonte antes de iniciar correções.
> Legenda de estado: `[ ] Pendente` · `[x] Concluído` · `[-] Falso positivo / Não aplicável` · `[~] Adiado (refactor estrutural)`

### Fase 1 — Bugs Funcionais Críticos & Médios (Correção Imediata)

| Estado | ID | Validação | O que corrigir |
|---|---|---|---|
| [x] | **P1-01** | ✅ Confirmado | Bloqueado início de exame com camião rígido em `App.tsx:handleStartExam` (toast explicativo) e removido `!options.spawnOverride` da guarda de compatibilidade em `MainScene.ts:spawnVehicleRig`. |
| [x] | **P1-02** | ✅ Confirmado | Removido `repair: true` do arranque de exame (`App.tsx:handleStartExam`) e aplicada a validação de integridade a **100%** (`isTruckDamageAt100`): quando o trator precisa de reparação, a janela de exames (`LicensesModal.tsx`) exibe aviso vermelho no topo e desativa todos os botões de exame (sem toast). |
| [x] | **N-01** | ✅ Confirmado | Adicionado `this.lightOcclusionSystem?.hideAll()` no ramo `isEditorMode \|\| !this.truck` em `MainScene.ts:updateWebGLLighting` e ao entrar no editor (`toggleEditorMode`). |
| [x] | **N-02** | ✅ Confirmado | Adicionado teto `MAX_DELIVERED_MISSION_TRAILERS = 8` com reciclagem FIFO (`pruneDeliveredMissionTrailers`) e limpeza da lista em `reseedWorld()` / `rebuildTrailers()`. |
| [x] | **P2-01** | ✅ Confirmado | Subscrito `ReputationSystem.getInstance().subscribe(...)` com versão reativa (`fleetVersion`) em `DealershipModal.tsx` para atualizar o cartão imediatamente após "Comprar p/ Frota" em Sandbox. |
| [x] | **P2-04** | ✅ Confirmado | Adicionado cleanup (`destroy()` + `.clear()`) de `this.dealershipTexts` no handler `shutdown` de `MainScene.ts`. |
| [x] | **P2-05** | ✅ Confirmado (nuance) | Completado `hasTelemetryChanged` em `useGameTelemetry.ts` com `examTitle`, `maxCollisions`, `requireReverse`, `trailerLabel` e `gps.etaSec` + teste unitário dedicado. |
| [x] | **N-05** | ✅ Confirmado | Persistido `saveShadowMode(next)` diretamente em `App.tsx:handleCycleShadowMode`, mesmo quando `scene === null`. |

### Fase 2 — Otimização de Sombras & Robustez (Baixo/Médio)

| Estado | ID | Validação | O que corrigir |
|---|---|---|---|
| [x] | **N-03** | ✅ Confirmado (nuance) | Adicionado *dirty-check* por assinatura (`lastHeadlightSignature`) em `LightOcclusionSystem.updateHeadlights` (salta raycast, `getImageData` e `putImageData` quando parado sem alteração) + resolução adaptativa (`160×160` em mobile `<768 px`, `224×224` em desktop). |
| [x] | **N-09** | ✅ Confirmado | Adicionado filtro angular ao cone frontal + limite dos `48` troncos mais próximos em `WorldTerrain.getTreeTrunksInAABB`, invocada a partir de `MainScene.updateWebGLLighting`. |
| [x] | **N-06** | ✅ Confirmado | Quantizado `ambientHex` em passos de 4 por canal RGB (`& 0xfc`, preservando `0xffffff`) em `WorldObjects.setAmbientTint` e `WorldTerrain.setAmbientTint`. |
| [x] | **N-07** | ✅ Confirmado | Reutilizados arrays/buffers (`.length = 0`) nos hotspots de `MainScene`, `LightOcclusionSystem`, `TrafficSystem.getVehicleOccluders` e `WorldTerrain.getTreeTrunksInAABB`. |
| [x] | **N-08 / P3-02** | ✅ Confirmado | Centralizado `PREFERENCE_KEYS.shadowMode` (`rigmaster_shadow_mode`) em `SaveManager.ts` (importado por `LightOcclusionSystem.ts`) e migrado `ReputationSystem.ts` para usar `SAVE_KEYS`. |
| [x] | **P3-03** | ✅ Confirmado | Validada direção (`projStart <= projGoal + 1e-3`) no atalho de mesmo segmento em `GpsSystem.ts` quando `seg.oneWay === true` + teste unitário dedicado. |
| [x] | **P3-06** | ✅ Confirmado | Criado helper `isDomInputElement` (incluindo `SELECT`) e aplicado aos atalhos globais em `App.tsx`. |
| [x] | **P3-07** | ✅ Confirmado | `LicenseSystem.startExam` recusa sobrescrever exame ativo (`return false`, exceto `{ force: true }`) + guarda em `App.tsx` + teste unitário. |
| [x] | **P3-08** | ✅ Confirmado | Validado `if (!scene)` antes de `licSys.startExam()` em `App.tsx:handleStartExam`. |
| [x] | **P3-01** | ✅ Confirmado | Removidos campos de física divergentes de `SchoolTruckCatalog.ts`; metadados visuais (`width`, `length`, `cabColor`, `accentColor`, `canCoupleTrailer`) derivados diretamente de `TRUCK_CATALOG` + teste unitário. |

### Achados com Nuance, Falsos Positivos ou Refactor Separado

| Estado | ID | Validação | Observação técnica |
|---|---|---|---|
| [x] | **N-04** | ⚠️ Parcial | Clarificado em `agents.md` que `layer 1` isola edifícios/árvores do solo e aplica oclusão dinâmica a veículos IA e atrelados sobre a ponte, mantendo guarda-corpos metálicos abertos. |
| [x] | **P3-05** | ⚠️ Nuance crítica | Ajustado `0.016` → `1 / 60` em `TrafficSystem.ts` com comentário explícito do pareamento obrigatório com `* 60` em `DamageSystem.computeNormalImpactSpeedPxS` (evitando quebra a 144 FPS). |
| [-] | **P3-09** | ❌ Falso positivo | `MissionSystem.getAllTemplates()` (`MissionSystem.ts:917-919`) **já devolve `[...MISSION_TEMPLATES, ...this.customMissions]`**. Portanto, `MainScene.ts:2663` **já valida** o hub de origem nas missões customizadas. Nenhuma alteração necessária. |
| [x] | **P3-04** | ✅ Confirmado (27 `any`) | Eliminadas 100% das 27 ocorrências de `any` em `src/` (`World.ts`, `RoadNetwork.ts`, `WorldObjects.ts`, `Trailer.ts`, `Truck.ts`, `MainScene.ts`, `EditorScene.ts`), substituídas por `MatterCollisionEvent`/`MatterCollisionPair`, `ExamStatus`, `Phaser.GameObjects.GameObject[]` e `unknown` + *runtime guards* (`grep` = 0). |
| [x] | **P2-03** | ✅ Confirmado | Eliminados 100% dos `setInterval` de polling em `App.tsx` (`100 ms`) e `WorldMapModal.tsx` (`600 ms`). Migrados para subscrições *push* orientadas a eventos (`MainScene.subscribeTelemetry`, `subscribeEditorMode`, `subscribeZoom`, evento `main-scene-ready`, `LicenseSystem.subscribe` com guarda `hasExamChanged`, e `WeatherSystem.subscribeCells` com cadência de `0.6 s`). |
| [x] | **P2-02** | ✅ Confirmado (incremental) | Extraído `LightingController` (`src/systems/LightingController.ts`, 584 linhas, com 4 funções puras testadas em Node) retirando a iluminação dinâmica WebGL de `MainScene.ts` (`6 598 → 6 280` linhas) e extraído o hook `useKeyboardShortcuts` (`src/hooks/useKeyboardShortcuts.ts`) de `App.tsx`. |

### Comandos de verificação

```bash
npx tsc --noEmit
npm test
git log --oneline -6
wc -l src/App.tsx src/scenes/MainScene.ts src/world/LightOcclusionSystem.ts src/systems/LightOcclusionMath.ts
grep -rn "as any\|: any\|<any>" src --include=*.ts --include=*.tsx | wc -l
```

---

*Revisão baseada no estado do repositório em `a25f15a` (2026-11-30). Triagem verificada contra o código-fonte em `2026-11-30`; este documento serve de tracker vivo das correções.*
