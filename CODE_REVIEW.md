# Code Review — Expansão do Mundo, Ferries e Ilhas Offshore

> **Baseline:** `main` @ `f3a43a6` (intervalo revisto: `5b0c2be..f3a43a6`, 9 commits)
> **Data da revisão:** 2026-12-03
> **Âmbito:** mundo expandido, ferries Ro-Ro, 5 ilhas offshore, 300 missões de ferry, pintura de terreno pixelated, clima/crosswind, áudio, sprites e UI.
> **Estado do repositório:** working tree limpo. Esta revisão altera apenas este documento; nenhum ficheiro de código foi modificado.

Este documento é escrito para ser executado por agentes de IA e por revisores humanos. Cada achado tem **ID**, **severidade**, **localização**, **impacto**, **correção proposta** e **critérios de aceitação**. Corrigir por ordem de severidade e validar com os comandos da secção final.

---

## 1. Resumo executivo

A implementação está **funcional e estável**: `npx tsc --noEmit` passa sem erros e `npm test` passa com **114 testes** (29 da fase 1 + 85 do core). Os grandes riscos da revisão anterior — migração WebP, carregamento tiered de sprites, dados de ferry/missões em JSON, separação da UI de touch/workshop, deduplicação de advisories, células de tempestade nas ilhas e configuração de crosswind — estão **resolvidos**.

Não foram encontrados bloqueadores críticos. Restam **3 achados de severidade média** e **8 de severidade baixa**, sobretudo invariantes de arquitetura (configuração duplicada), consistência de licenças em missões rígidas e pequenas dívidas de manutenção/performance.

| Severidade | Quantidade | Áreas |
|---|---:|---|
| 🔴 Crítica | 0 | — |
| 🟠 Média | 3 | Missões rígidas, GPS de ferry, geografia do terreno |
| 🟡 Baixa | 8 | Configuração, performance, robustez de dados, UI, manutenção |
| ✅ Resolvidos | 12 | Itens da revisão anterior confirmados no código |

**Correção mínima recomendada antes do próximo merge:** M1 (licenças das missões rígidas), M2 (coordenadas de aproximação dos ferries) e M3 (fonte única da geografia). As restantes podem entrar num PR de limpeza técnica.

---

## 2. O que foi verificado

- Pull e histórico: `30ada45`, `894c5aa`, `5a2d7d1`, `fe12fa6`, `fb16dab`, `33fe80a`, `ac52140`, `94abab1`, `f3a43a6`.
- Leitura direta de `FerrySystem.ts`, `WorldGeographyConfig.ts`, `WorldTerrain.ts`, `TerrainPaintMath.ts`, `MissionSystem.ts`, `WeatherSystem.ts`, `GpsSystem.ts`, `MainScene.ts`, `App.tsx`, `AudioEngine.ts`, `SpriteRegistry.ts`, `WorldObjects.ts` e componentes de UI.
- Validação do grafo de rotas com script Node: **16 rotas bidirecionais**, **9 terminais**, todos os terminais alcançam os outros 8.
- Validação dos perfis de ilha: 5 ilhas × 5 `cargoFlavors` = 25 perfis; o gerador produz **175 + 100 + 25 = 300 missões** de ferry/inter-ilhas.
- Verificação de que camiões rígidos continuam impedidos de iniciar exames (`App.tsx:765-773`), conforme regra de domínio.
- Execução de `npx tsc --noEmit` e `npm test` (resultados na secção 7).

---

## 3. Achados atuais

### 🟠 M1 — Missões vocacionais rígidas exigem uma carta diferente da do único camião elegível

**Severidade:** Média
**Ficheiros:** `src/systems/MissionSystem.ts:816`, `:837`, `:949`, `:971`; `src/systems/TruckCatalog.ts:778`, `:1188`; `src/systems/LicenseSystem.ts:242-244`

**Problema:** As quatro missões rígidas abaixo exigem `requiredLicense: 'CE'`, mas o único camião aceite por cada uma exige a carta `H` no catálogo:

| Missão | `requiredLicense` | Camião em `allowedRigidTypes` | Carta do camião |
|---|---|---|---|
| `rigid_industrial_concrete_rush` (`MissionSystem.ts:816`) | `CE` | `concrete_mixer_8x4` | `H` (`TruckCatalog.ts:778`) |
| `rigid_harbor_concrete_pier` (`MissionSystem.ts:837`) | `CE` | `concrete_mixer_8x4` | `H` |
| `rigid_serra_tatra_storm` (`MissionSystem.ts:949`) | `CE` | `tatra_phoenix_8x8` | `H` (`TruckCatalog.ts:1188`) |
| `rigid_historic_tatra_rescue` (`MissionSystem.ts:971`) | `CE` | `tatra_phoenix_8x8` | `H` |

`LicenseSystem.isUnlocked()` verifica a carta exata, sem hierarquia nem pré-requisitos. Em Carreira, um jogador que desbloqueie `H` e compre a Betoneira/Tatra continua a não ver estas missões enquanto não desbloquear também `CE`; inversamente, com `CE` mas sem `H` não pode comprar o camião. O teste 15 de `test-phase1-systems.ts` não deteta o problema porque chama `unlockAllLicenses()` antes de testar as missões rígidas.

**Impacto:** progressão vocacional inconsistente e potencialmente inacessível para o perfil de jogador que segue a rota `H` (bitrem). Quatro missões de Carreira podem ficar permanentemente ocultas.

**Correção proposta:**
1. Escolher uma fonte única de verdade: para missões `vehicleMode: 'rigid'`, derivar a carta exigida de `TRUCK_CATALOG[allowedRigidTypes[0]].requiredLicense` (ou validar no arranque que coincidem).
2. Alternativamente, alterar as quatro missões para `requiredLicense: 'H'` e documentar a decisão.
3. Adicionar teste que compare `requiredLicense` da missão com a carta do camião elegível, sem `unlockAllLicenses()`.

**Critérios de aceitação:**
- [ ] Todas as missões `vehicleMode: 'rigid'` têm `requiredLicense` compatível com a carta do(s) camião(ões) em `allowedRigidTypes`.
- [ ] Com apenas `H` desbloqueada e a Betoneira 8×4 ativa, as duas missões de betão aparecem e podem ser aceites.
- [ ] O teste de regressão falha no código atual e passa após a correção.
- [ ] `npm test` continua verde.

---

### 🟠 M2 — Coordenadas de aproximação dos ferries estão hardcoded e duplicam os berths reais

**Severidade:** Média
**Ficheiros:** `src/systems/GpsSystem.ts:132-142`, `src/systems/GpsSystem.ts:166-227`; `src/world/WorldObjects.ts:1191-1205`; `src/world/rigworld.json` (objetos `ferry_berth`)

**Problema:** `FERRY_APPROACH_COORDS` mantém manualmente as coordenadas do apron de cada terminal (atualmente 460 px do berth). Os berths reais vêm de `world.ferryBerths`, que lê `rigworld.json` e é a fonte usada pelo embarque em `MainScene`. As listas coincidem hoje, mas qualquer edição do mapa no Editor move o berth e deixa o GPS a apontar para o local antigo. Além disso, `Object.keys(FERRY_APPROACH_COORDS)` é usado para construir o grafo de terminais, pelo que um terminal novo em `ferryRoutes.json` sem entrada aqui é ignorado silenciosamente.

**Impacto:** o jogador segue o GPS até uma posição errada e não encontra o ferry; rotas novas podem não ser encaminhadas. É uma regressão provável assim que o editor de mundo for usado para mover/renomear terminais.

**Correção proposta:**
1. Guardar `approachX/approachY` no objeto `ferry_berth` (ou num catálogo por terminal) e expor em `FerryBerthZone`.
2. Fazer `resolveCrossWaterFerryStep()` receber a lista de berths/terminais, em vez de ler uma constante local.
3. Validar no arranque/teste que todos os terminais de `FERRY_ROUTES` existem no catálogo e têm aproximação definida.

**Critérios de aceitação:**
- [ ] Mover um berth no `rigworld.json` altera automaticamente a coordenada de aproximação usada pelo GPS.
- [ ] Um terminal presente em `ferryRoutes.json` mas ausente no catálogo falha de forma explícita (teste), não é ignorado.
- [ ] Teste compara cada aproximação com o berth correspondente e garante que está do lado de terra.
- [ ] `npm test` continua verde.

---

### 🟠 M3 — `WorldTerrain.regionAt()` duplica bounds e coordenadas que já existem em `WORLD_GEOGRAPHY_CONFIG`

**Severidade:** Média
**Ficheiros:** `src/world/WorldTerrain.ts:1415-1523`; `src/world/WorldGeographyConfig.ts:164-211`; `src/world/WorldTerrain.ts:1205-1207`

**Problema:** `biomeAt()` já usa `getOffshoreIslandAt()` e a configuração central, mas `regionAt()` continua a repetir literalmente os limites e centros das ilhas:
- Frost: `y < -6600 && x > 3600 && x < 14800` (`WorldTerrain.ts:1417`) vs `bounds: { minX: 3600, maxX: 14800, maxY: -6600 }` (`WorldGeographyConfig.ts:177`).
- Dunes: `y > 17400 && x > 17600` (`:1427`) vs `bounds: { minX: 17600, minY: 17400 }` (`:188`).
- Emerald: `x < -5600 && y > 400 && y < 9400` (`:1439`) vs `bounds: { maxX: -5600, minY: 400, maxY: 9400 }` (`:199`).
- South: `y > 20200 && x > 1000 && x < 13000` (`:1449`) vs `bounds: { minX: 1000, maxX: 13000, minY: 20200 }` (`:210`).
- Atlantic: `x < 900 && y > 11200` (`:1518`) **sem** `maxY: 17600`; chamadas fora dos bounds configurados caem em floresta/relva.

O comentário do fast-path de `elevationAt()` (`:1205-1207`) também afirma que a Ilha Atlântica e a Ilha Sul ficam a 0 m nesse retângulo, mas o retângulo (`x 50..13400`, `y 50..19400`) não cobre a Atlântica (x negativo) nem a Sul (y > 20200); ambas são tratadas no bloco seguinte.

**Impacto:** alterar a configuração central não altera a classificação visual/minimapa/overview das ilhas; o invariante “single source of truth” é violado e a divergência só é detetada visualmente. A falta de `maxY` na Atlântica faz com que chamadas diretas a `regionAt()` fora dos bounds configurados (por exemplo, oceano a sul) devolvam floresta/relva em vez de um valor neutro.

**Correção proposta:**
1. Em `regionAt()`, usar `getOffshoreIslandAt(x, y)` e os campos de `WORLD_GEOGRAPHY_CONFIG.offshoreIslands` para decidir a fronteira de cada ilha.
2. Mover os centros/raios de sub-regiões (porto polar, lago, oásis, mesas) para blocos nomeados da configuração, em vez de números soltos.
3. Corrigir o comentário do fast-path de `elevationAt()`.

**Critérios de aceitação:**
- [ ] Alterar um `bounds` em `WORLD_GEOGRAPHY_CONFIG` move a classificação de `regionAt()` sem editar `WorldTerrain.ts`.
- [ ] `regionAt()` não contém bounds numéricos duplicados das ilhas.
- [ ] Teste verifica o centro e os quatro limites de cada ilha, incluindo o oceano a sul da Atlântica.
- [ ] `npm test` continua verde.

---

### 🟡 B1 — Espaçamento do pup trailer no desembarque usa um valor mágico diferente do config

**Severidade:** Baixa
**Ficheiros:** `src/scenes/MainScene.ts:5675`, `src/scenes/MainScene.ts:1698`; `src/systems/FerrySystem.ts:271-276`

**Problema:** `updateActiveFerryCrossing()` passa `pupSpacingPx: 112`, e o spawn em `spawnVehicleRig()` usa `const pupOffset = 112`. O config `FERRY_BOARDING_CONFIG.disembark.defaultPupSpacingPx` vale `162` e nunca é usado nesse caminho. O mesmo `112` está duplicado em dois locais.

**Impacto:** dois valores de referência para a mesma geometria. Se o comprimento do bitrem mudar, o desembarque pode sobrepor ou separar mal os trailers, e o config torna-se enganador.

**Correção proposta:** exportar uma constante única (por exemplo `BITREM_PUP_OFFSET_PX`) ou passar o offset real do conjunto a `computeFerryDisembarkPose()`; alinhar `defaultPupSpacingPx` com o valor usado no spawn ou removê-lo se for obsoleto.

**Critérios de aceitação:**
- [ ] O spawn e o desembarque usam a mesma constante/fonte.
- [ ] Teste compara a distância pup↔lead no spawn com a pose de desembarque.
- [ ] Não existem `112` literais duplicados para esta geometria.

---

### 🟡 B2 — `addPaintStroke()` aceita `softness` e `edgeMode` mas ignora-os

**Severidade:** Baixa
**Ficheiros:** `src/world/WorldTerrain.ts:691-705`

**Problema:** A assinatura ainda declara `edgeMode?: TerrainPaintEdgeMode` e `softness?: string`, mas o corpo força sempre `edgeMode: 'pixelated'` e nunca lê `softness`. É resíduo da migração de pincéis suaves para pixelated. Nenhum caller atual passa estes campos, mas a API sugere suporte que não existe.

**Impacto:** dívida de API; um agente futuro pode assumir que `softness` funciona e introduzir um bug silencioso.

**Correção proposta:** remover `softness` e tornar `edgeMode` opcional apenas por compatibilidade de leitura (ou removê-lo também), atualizando `EditorScene` e testes. Manter a migração de JSON antigo em `fromPaintJSON()`.

**Critérios de aceitação:**
- [ ] Não existe `softness` na API pública de `WorldTerrain`.
- [ ] `edgeMode` é `'pixelated'` por tipo, não apenas por atribuição.
- [ ] `npx tsc --noEmit` e `npm test` passam.

---

### 🟡 B3 — Preview do pincel no editor é recalculado em todos os frames

**Severidade:** Baixa
**Ficheiros:** `src/scenes/EditorScene.ts:2852`; `src/world/TerrainPaintMath.ts:210-268`

**Problema:** Enquanto o ponteiro está sobre o mapa, `buildPixelatedBrushPreview()` percorre e avalia todas as células do footprint em cada frame, mesmo que o ponteiro não se tenha movido. Com o raio máximo de 480 px e células de 16 px, são milhares de chamadas a `isPixelatedPaintCellFilled()` (com ruído/dither) por frame.

**Impacto:** possível queda de FPS no editor em máquinas modestas, sobretudo em mobile; trabalho redundante quando o cursor está parado.

**Correção proposta:** cachear o último preview por `(cellX, cellY, radius, seed)` e só recalcular quando a célula ou o raio mudarem; opcionalmente limitar a taxa a 30 Hz.

**Critérios de aceitação:**
- [ ] Com o ponteiro imóvel, `buildPixelatedBrushPreview()` não é chamado repetidamente.
- [ ] O preview visual mantém o mesmo alinhamento de 16 px.
- [ ] Teste/perfil confirma redução de chamadas em frames parados.

---

### 🟡 B4 — `AudioEngine` descarrega e descodifica todos os samples em paralelo sem limite

**Severidade:** Baixa
**Ficheiros:** `src/systems/AudioEngine.ts:235-263`

**Problema:** `loadCustomManifest()` usa `Promise.all()` sobre todas as entradas configuradas. Hoje o manifest tem 11 samples, mas o catálogo tem 31 slots e pode crescer. Todos os fetches e `decodeAudioData()` arrancam ao mesmo tempo no primeiro gesto do utilizador.

**Impacto:** pico de rede, CPU e memória no arranque; risco de jank em mobile e de pressão no `AudioContext`. O cleanup por `disposed`/`ctxRef` existe, mas não limita a concorrência.

**Correção proposta:** usar uma fila com concorrência fixa (2–3) ou descodificação sequencial; manter as verificações de `disposed`/`ctxRef` entre cada passo.

**Critérios de aceitação:**
- [ ] Nunca há mais de N fetches/decodes simultâneos.
- [ ] `dispose()` durante o carregamento aborta a fila restante.
- [ ] O fallback procedural continua a funcionar se um sample falhar.

---

### 🟡 B5 — `FerryModal` duplica preços de suplemento e mostra-os em Sandbox

**Severidade:** Baixa
**Ficheiros:** `src/components/FerryModal.tsx:38-41`; `src/systems/FerrySystem.ts:240-243`

**Problema:** As etiquetas `(+120 € convés longo)` e `(+65 €)` estão hardcoded. Os valores coincidem hoje com `FERRY_BOARDING_CONFIG.fareSurchargesEur` (65 + 55 = 120), mas qualquer alteração ao config desalinha a UI. Em Sandbox, a barra mostra “Travessia Gratuita” ao lado de “+120 €”, o que é contraditório.

**Impacto:** inconsistência de preços entre UI e lógica de cobrança; confusão em Sandbox.

**Correção proposta:** derivar as etiquetas de `FERRY_BOARDING_CONFIG.fareSurchargesEur` e suprimir o suplemento quando `info.isSandbox`.

**Critérios de aceitação:**
- [ ] Alterar o config reflete-se automaticamente no modal.
- [ ] Em Sandbox não aparece qualquer suplemento em €.
- [ ] Teste de UI/snapshot cobre os dois estados.

---

### 🟡 B6 — Perfis de missão das ilhas são carregados por cast, sem validação em runtime

**Severidade:** Baixa
**Ficheiros:** `src/systems/MissionSystem.ts:980-1008`, `:1010-1165`; `src/data/islandMissionProfiles.json`

**Problema:** `islandMissionProfilesData.islandMissionProfiles as Record<IslandHubId, IslandMetaInfo>` confia no JSON. Se faltar uma ilha, um `cargoFlavors` ou um campo obrigatório, o erro só aparece em runtime (ou gera missões com `undefined`). O gerador de 300 missões também continua inline; apenas os dados foram externalizados.

**Impacto:** um erro de edição no JSON passa nos testes atuais e quebra a geração de missões em produção.

**Correção proposta:** validar o JSON no arranque (ou num teste dedicado) verificando as 5 ilhas, 5 flavors por ilha, `requiredLicense`/`requiredAxleConfig` válidos e `dockIndex` dentro dos docks existentes. Considerar um schema leve (Zod ou validador manual sem dependências).

**Critérios de aceitação:**
- [ ] JSON inválido falha com mensagem clara num teste, não em runtime.
- [ ] Teste garante 5 × 5 perfis e exatamente 300 missões geradas.
- [ ] `dockIndex` de cada flavor existe nos docks da ilha de destino.

---

### 🟡 B7 — `WorldTerrain.ts` continua monolítico (2 736 linhas)

**Severidade:** Baixa (manutenção)
**Ficheiro:** `src/world/WorldTerrain.ts`

**Problema:** Apesar de `WorldGeographyConfig` e `TerrainPaintMath` já terem sido extraídos, a classe ainda acumula elevação, biomas, geração de chunks, detalhe visual, overview, pintura e migração de JSON. Continua a ser o maior ficheiro do projeto e o mais difícil de rever.

**Impacto:** risco de regressões em alterações de terreno; revisões grandes e lentas; acoplamento entre render e dados.

**Correção proposta:** extrair sem alterar comportamento:
- `WorldPaintedSurface` — strokes, grelha, `getPaintedMaterialAt`, `to/fromPaintJSON`, undo.
- `WorldChunkRenderer` — `compositeChunk`, `compositePaintStrokes`, detail sprites, overview.
- `WorldBiomeSystem` — `regionAt`, `biomeAt`, cores/paletas.
Manter `WorldTerrain` como fachada pública para não tocar em `MainScene`/`EditorScene`.

**Critérios de aceitação:**
- [ ] `WorldTerrain.ts` abaixo de ~1 500 linhas (ou exceção documentada).
- [ ] API pública preservada; `npm test` verde.
- [ ] Sem alteração visual em comparação lado a lado.

---

### 🟡 B8 — Cobertura de testes não cobre os invariantes desta revisão

**Severidade:** Baixa
**Ficheiros:** `scripts/test-core-systems.ts`, `scripts/test-phase1-systems.ts`

**Problema:** A cobertura nova é boa (ferries, geografia, pintura, clima, crosswind, sprites), mas faltam testes para exatamente os riscos acima:
- `regionAt()` nos limites das ilhas e oceano adjacente.
- Coerência entre `requiredLicense` da missão rígida e a carta do camião elegível.
- Alinhamento entre `FERRY_APPROACH_COORDS` e os berths reais.

**Impacto:** as regressões M1–M3 podem voltar sem falha de CI.

**Correção proposta:** adicionar três testes focados, cada um a falhar no código atual e a passar após a correção.

**Critérios de aceitação:**
- [ ] Teste de `regionAt()` por ilha e por limite.
- [ ] Teste de licença missão↔camião rígido.
- [ ] Teste de aproximação GPS↔berth.
- [ ] `npm test` continua a reportar 0 falhas.

---

## 4. Itens da revisão anterior confirmados como resolvidos

| Item anterior | Estado | Evidência |
|---|---|---|
| Extensão WebP hardcoded | ✅ Resolvido | `SpriteUrlUtils.ts:10-21` infere a extensão; usado em `SpriteRegistry.ts:714`; teste `inferImageExtension` passa. |
| `maxParallelDownloads: 10` | ✅ Resolvido | `config.ts:88` usa `6`, alinhado com HTTP/1.1. |
| `FERRY_ROUTES` inline | ✅ Resolvido | `src/data/ferryRoutes.json`; **16 rotas bidirecionais** (não 20), grafo totalmente conexo entre 9 terminais. |
| Perfis de missão inline | ✅ Resolvido | `src/data/islandMissionProfiles.json`; 5 ilhas × 5 flavors. Gerador ainda inline (B6). |
| `TouchControls` monolítico | ✅ Resolvido | `TouchControls.tsx` com 182 linhas + `components/touch/*` (5 subcomponentes). |
| `WorkshopUpgradesModal` monolítico | ✅ Resolvido | `WorkshopUpgradesModal.tsx` com 286 linhas + `components/workshop/*` (3 subcomponentes). |
| Lógica de advisories duplicada | ✅ Resolvido | `MissionsModal.tsx:5-6` importa `getMissionBiomeCoverage`/`getMissionBiomeAdvisories` de `MissionSystem`. |
| Sem tempestades nas ilhas | ✅ Resolvido | `WeatherSystem.ts:286-512` inclui células para as 5 ilhas; teste confirma 16 células e clima por ilha. |
| Crosswind com números mágicos | ✅ Resolvido | `CROSSWIND_PHYSICS_CONFIG` em `WeatherSystem.ts:104-140`. |
| `flower_garden` remapeado em silêncio | ✅ Resolvido | `WorldTerrain.ts:905-912` emite `console.warn` com contagem migrada. |
| Lista crítica de sprites manual | ✅ Resolvido | `SpriteRegistry.ts:569` deriva de `entry.critical`; teste confirma 53 críticos. |
| `blendRgbTint` sem documentação | ✅ Resolvido | Comentário em `SpriteStylePresets.ts:318-326` explica a diferença para filtros Canvas2D. |
| Sem testes para ferry/geografia/pintura/clima | ✅ Resolvido | `test-core-systems.ts:165-188` importa e testa estes sistemas; 85 testes core. |
| Downtown de `rigworld.json` substituído por grelha de lâmpadas | ✅ Resolvido | Teste `DowntownExpansion` confirma 20 estradas, 161 edifícios e sprites no Editor. |

**Correções de factos no documento antigo:**
- O total de rotas é **16**, não 20.
- Os 9 terminais são **4 continentais** (`shipyard_north`, `downtown_south`, `arctic_fjord`, `desert_fjord`) + **5 ilhas**, não “3 + 5 + 1”.
- O gerador de ilhas produz **300 missões**; o catálogo total tem **341 templates** (300 + 41 base).
- Camiões rígidos **não** realizam exames: `App.tsx:765-773` bloqueia com toast e remete para missões vocacionais.

---

## 5. Pontos positivos confirmados

- **Sprites:** 171 sprites WebP no disco, 0 referências em falta, 0 PNG obsoleto; pack crítico com 53 assets.
- **Ferries:** 9 terminais ligados por 16 rotas; boarding valida camião, atrelado, pup, alinhamento (±24°) e paragem; tarifas com suplementos e Sandbox gratuito.
- **Ilhas:** 5 zonas distintas com porto, hub, garagem, docas, estradas e clima próprio; todas têm pelo menos 5 missões por hub.
- **Missões:** 300 missões de ferry/inter-ilhas data-driven, com carta, eixo, certificados e hazard por flavor.
- **Terreno:** pintura pixelated de 16 px com ruído coerente entre chunks; preview alinhado ao resultado baked.
- **Arquitetura:** `WorldGeographyConfig` e `TerrainPaintMath` são puros (sem Phaser/DOM), testáveis em Node.
- **UI:** separação efetiva de touch e workshop, com componentes pequenos e responsabilidades claras.

---

## 6. Ordem de correção sugerida

| Ordem | ID | Trabalho | Esforço |
|---:|---|---|---|
| 1 | M1 | Alinhar licenças das missões rígidas + teste | ~1 h |
| 2 | M2 | Mover aproximações para o berth/catálogo + teste | ~2–3 h |
| 3 | M3 | `regionAt()` orientado à configuração + teste | ~2–3 h |
| 4 | B1/B2 | Constante única do pup; limpar API de pintura | ~1 h |
| 5 | B3/B4 | Cache do preview; concorrência do áudio | ~2 h |
| 6 | B5/B6 | Preços derivados do config; validar JSON | ~2 h |
| 7 | B7/B8 | Extrações de `WorldTerrain`; testes em falta | ~1 dia |

**Total estimado:** ~2 dias de refatoração focada, sem alterar gameplay.

---

## 7. Verificação

Executado nesta revisão:

```bash
npx tsc --noEmit   # sem erros
npm test           # 29 phase1 + 85 core = 114 testes, 0 falhas
```

Resultado detalhado:
- Fase 1: **29/29** ✅
- Core: **85/85** ✅
- Falhas: **0**

Comandos a repetir após cada correção:

```bash
npx tsc --noEmit
npm test
```

---

## 8. Nota de processo

- Não foi alterado código-fonte nesta revisão.
- Não foi feito commit/push deste documento.
- O ficheiro `CODE_REVIEW_2026-11-30.md` mantém-se como tracker histórico; este `CODE_REVIEW.md` é a fotografia atual do intervalo `5b0c2be..f3a43a6`.
