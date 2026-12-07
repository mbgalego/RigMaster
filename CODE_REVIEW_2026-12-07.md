# Code Review — Pull `5062a26` (v2.34.6)

**Repositório:** `/home/miguel/Projects/RigMaster`
**Branch:** `main` @ `5062a26` (igual a `origin/main`)
**Data da revisão:** 2026-12-07
**Âmbito:** `git pull --ff-only` → *Already up to date* (sem novos commits). Revisto o commit de topo `5062a26` — `feat: implement parallel world terrain prewarming` — 17 ficheiros, **+2 036 / −354** linhas.
**Estado:** working tree limpo; nenhum ficheiro de código foi alterado por esta revisão.

---

## 1. Estado de saúde (verificado antes da revisão)

| Verificação | Resultado |
|---|---|
| `git pull --ff-only` | Already up to date |
| `npm run lint` (`tsc --noEmit`, strict) | ✅ sem erros |
| `npm test` (`test:phase1` + `test:core`) | ✅ 30 + 105 = **135 testes**, 0 falhas |
| `npm run build` | ✅ build concluído (2,42 s); avisos pré-existentes de chunks >500 kB e do `FerryModal` duplamente importado |
| Versão | `package.json` `2.34.6` = `agents.md` v2.34.6 = changelog atualizado |

A base está saudável: os achados são de **lógica, robustez e cobertura de testes**, não de compilação.

---

## 2. O que entrou neste pull

- **`WorldOverviewCache.ts` / `worldOverview.worker.ts` / `worldOverviewMath.ts`** (novos, 1 080 linhas): pré-geração do overview do terreno, da base e da máscara do minimap num Web Worker, persistência em IndexedDB (`rigworld_overview_cache`), assinatura de cache versionada e rasterização de passagem única com *hillshading* por diferenças finitas.
- **`WorldBiomeSystem.ts` / `WorldTerrain.ts`**: `coastMetricFast`, `COAST_ACTIVE_BOXES`, `DEEP_LAND_BOXES`, *bbox* em `elevationAt`/`peakAltitude`, reutilização de `knownCoastMetric`/`knownAlt`, orçamento temporário de 8 chunks/frame enquanto o overview aquece.
- **`GpsSystem.ts` / `TrafficMath.ts`**: grelha espacial para fusão de nós, AABB de segmentos para *nearest projection*, poda A* com distância mínima ao retângulo, grafo de faixas com blocos de 16 segmentos e *cache* por `WeakMap`.
- **`WorldObjects.ts`**: `deferIndexRebuild` para construção O(N) de índices/corpos sólidos.
- **`StaticWorldChunks.ts` / `SpriteRegistry.ts` / `MainScene.ts`**: re-cozedura seletiva via `missingSolidKeys` (Proxy) na conclusão do Tier-2 e pré-aquecimento do atlas de oclusão em *idle* apenas depois do streaming.
- **`MinimapScene.ts`**: base/máscara do minimap passam a vir do cache assíncrono.
- **Documentação:** `agents.md` e `package.json` atualizados para v2.34.6; changelog descreve corretamente as mudanças.

---

## 3. Resumo executivo

| ID | Severidade | Título |
|---|---|---|
| **N-01** | 🔴 Alto | Falha do Worker/decode não notifica subscritores: minimap fica permanentemente sem terreno |
| **N-02** | 🟠 Médio | Fallback *main-thread* cobre o overview mas não a base/máscara do minimap |
| **N-03** | 🟠 Médio | Invalidação seletiva falha quando o primeiro *bake* não tem `solidTex` |
| **N-04** | 🟠 Médio | ~2 000 linhas novas sem um único teste unitário novo |
| **N-05** | 🟡 Baixa | Prazo de *idle prewarm* não é cancelado no `shutdown` |
| **N-06** | 🟡 Baixa | Mudança de *tie-breaking* em `projectPointOntoLane` em vértices de faixa |
| **N-07** | 🟡 Baixa | `gridKey` do GPS colide fora de ±32 768 células (latente) |
| **N-08** | 🟡 Baixa | Smoke test de semáforos espera 2 de 17 texturas e engole o *timeout* |
| **N-09** | 🟡 Baixa | Seed/patches do prewarm duplicados em `MainScene.ts` |

**Correção mínima recomendada antes de aceitar como estável:** N-01 e N-02 (mesmo subsistema), depois N-03 e N-04. As restantes podem entrar num PR de limpeza.

**Achados antigos:** os três achados médios do `CODE_REVIEW.md` (03-12-2026) — M1 licenças de missões rígidas, M2 coordenadas de aproximação dos ferries e M3 duplicação de bounds em `regionAt()` — estão **resolvidos** e cobertos por testes (`✅ M1…`, `✅ M2:…`, `✅ M3:…` no `npm test`).

---

## 4. Achados em detalhe

### N-01 🔴 — Falha do pipeline não notifica subscritores

**Ficheiros:** `src/world/WorldOverviewCache.ts:265-385`, `:392-397`; `src/scenes/MinimapScene.ts:259-265`; `src/world/WorldTerrain.ts:712-716`, `:606-607`

`resolveOverviewPipeline()` tem apenas `try/finally`, sem `catch`. Em três caminhos devolve `null` **sem chamar `notifyListeners()`**: Worker indisponível/erro ou `ok:false` (`:294-295`), falha de decode de blobs (`:303`) e falha de conversão RGBA (`:341`). O `finally` apaga `pendingBySig`, pelo que uma tentativa posterior volta a falhar da mesma forma. `prewarm()` guarda a promise sem `.catch` (`:396`), convertendo exceções de `ImageData`/decode em *unhandled rejections*.

**Impacto:** `WorldOverviewCache.subscribe()` regista o callback e nunca mais é chamado. O minimap fica com o preenchimento plano `#091f33` de `MinimapScene.ts:256-257` (sem terra, sem máscara para pintura `clipWater`), o `overviewImg` do terreno nunca é criado e o orçamento de chunks permanece em `8/frame` (`:607`) indefinidamente. Os listeners órfãos retêm os canvases da cena no mapa global. Isto é uma regressão direta face ao código anterior, que sempre gerava ambas as texturas na *main thread*.

**Correção proposta:**
1. Envolver o pipeline em `try/catch` e, em qualquer falha, gerar o resultado na *main thread* com `renderMinimapBaseAndMaskRgba()` e `renderTerrainOverviewRgbaInto()` de `worldOverviewMath.ts`, preencher `readyBySig` e chamar `notifyListeners()` com o mesmo `WorldOverviewReadyResult`.
2. Anexar `.catch(...)` à promise em `pendingBySig` para nunca deixar rejeição sem tratamento.
3. Alternativamente, expor um resultado de falha explícito (`subscribe(sig, onReady, onError)`) e fazer cada consumidor aplicar o fallback local.

**Critérios de aceitação:**
- [ ] Simular `Worker` bloqueado/indisponível e confirmar que minimap e overview continuam a renderizar.
- [ ] Nenhuma promise rejeitada sem tratamento e nenhum listener preso no console.
- [ ] O orçamento de chunks volta a `1/frame` após o fallback.

---

### N-02 🟠 — Fallback *main-thread* existe só para o overview

**Ficheiros:** `src/world/WorldTerrain.ts:706-710`; `src/scenes/MinimapScene.ts:249-265`; `src/world/worldOverviewMath.ts:224`

`WorldTerrain.ensureOverview()` trata `typeof Worker === 'undefined'` com `chunkRenderer.ensureOverviewImage()`. `MinimapScene.ensureStaticBaseCache()` não tem caminho equivalente: chama `prewarm()` e espera apenas pelo `subscribe()`. A exportação `renderMinimapBaseAndMaskRgba()` existe em `worldOverviewMath.ts` mas não é usada em nenhum consumidor — o fallback foi claramente pensado e nunca ligado.

**Impacto:** mesmo quando a causa da falha é reconhecida pelo código (Worker ausente), o overview aparece mas o minimap fica permanentemente "oceano plano", incluindo a máscara usada pelas pinceladas de água sobre ilhas pintadas.

**Correção proposta:** mover o fallback para dentro de `WorldOverviewCache` (gera os três sources na *main thread* e notifica), ou adicionar em `MinimapScene` um ramo `typeof Worker === 'undefined'` espelho do de `WorldTerrain`, usando `renderMinimapBaseAndMaskRgba()`.

**Critérios de aceitação:**
- [ ] Com `Worker` removido do `window`, minimap e overview mostram terreno e máscara corretos.
- [ ] `clipWater` continua a respeitar ilhas pintadas nesse modo.

---

### N-03 🟠 — `missingSolidKeys` não cobre o caso "sem `solidTex` no primeiro bake"

**Ficheiros:** `src/world/StaticWorldChunks.ts:354-382`, `:655-685`; `src/scenes/MainScene.ts:738-746`

O Proxy que preenche `missingSolidKeys` é sempre passado em `scratches.solidImages`, mas o `bakeFn` só entrega `images` a `WorldObjects.render()` quando `scratches.solidCtx` existe — ou seja, quando `this.solidTex` já foi criado (`:669`, `MainScene.ts:738-746`). Se no primeiro bake nenhum sprite sólido Tier-1 estava disponível, **nenhuma chave é lida**, todos os chunks ficam com `missingSolidKeys` vazio. `refreshLoadedTextures()` cria o `solidTex` em `:354-370`, mas o loop de invalidação de `:373-382` ignora entradas com conjunto vazio.

**Impacto:** chunks cozidos com fallbacks vetoriais nunca são re-cozidos quando o Tier-2 chega — exatamente o oposto do objetivo da otimização. Em condições normais o Tier-1 já fornece sprites, mas o caminho degradado ( sprites Tier-1 falhados, arranque offline, sprite novo ) fica preso.

**Correção proposta:** quando `refreshLoadedTextures()` criar `solidTex` pela primeira vez, chamar `invalidateAll()`; em alternativa, marcar todas as chaves relevantes como missing nos bakes em que `solidCtx === null`.

**Critérios de aceitação:**
- [ ] Com `solidImages = {}` no arranque e sprites chegando depois, os chunks passam a usar sprites.
- [ ] Continua a não haver re-cozedura global quando os Tier-1 estavam presentes.

---

### N-04 🟠 — Nenhum teste novo para ~2 000 linhas

**Ficheiros:** `scripts/test-phase1-systems.ts`, `scripts/test-core-systems.ts` (inalterados no commit)

O commit não altera nenhum ficheiro de teste; a contagem continua em 135. Toda a lógica nova e de alto risco — `computeWorldOverviewSignature`, rasterização worker/IDB, decode de blobs, fallback RGBA, fast paths de `coastMetricFast`, grelhas do GPS/Traffic, `missingSolidKeys` — só é exercitada indiretamente, e os testes que existem não cobrem falhas de Worker, signatures inválidas, colisões de grelha nem a re-cozedura seletiva.

**Impacto:** os três achados acima (N-01 a N-03) passam despercebidos por `npm test`. A validação manual destas áreas é necessária para cada alteração futura.

**Correção proposta:** adicionar testes puros em `test-core-systems.ts` para `worldOverviewMath.ts` (signature muda com seed/patches/versão; RGBA deterministic; casos de borda), um teste de falha de pipeline com `Worker` mockado e um teste de `refreshLoadedTextures()` com `solidTex` criado tardiamente.

---

### N-05 🟡 — Handle de *idle prewarm* não é cancelado no `shutdown`

**Ficheiro:** `src/scenes/MainScene.ts:5146-5155`

`window.requestIdleCallback(runPrewarm, { timeout: 1500 })` (ou `setTimeout`) não guarda o handle. O `shutdown` da cena (`:851-925`) não o cancela. O guard `!this.sys?.isActive() || !this.world` evita trabalho com a cena inativa, mas uma cena Phaser reiniciada reutiliza a instância: o callback antigo pode correr contra o **novo** `world`/`lightOcclusionSystem`.

**Impacto:** retenção da cena até 1,5 s e possível pré-aquecimento duplicado/inesperado após restart.

**Correção proposta:** guardar o handle num campo, cancelá-lo em `shutdown` e capturar a identidade de `this.world` para comparar no `runPrewarm`.

---

### N-06 🟡 — *Tie-breaking* alterado em `projectPointOntoLane`

**Ficheiro:** `src/systems/TrafficMath.ts:588-641` (especialmente `:600`, `:617`, `:641`)

O novo código avalia primeiro o bloco cujo ponto médio está mais próximo e só atualiza o melhor resultado com `d2 < bestDistSq` (estritamente). Quando um ponto de consulta cai exatamente num vértice partilhado na fronteira de blocos (índice 16/32/…), dois segmentos têm distância igual e o vencedor passa a depender da ordem dos blocos, não do menor índice de segmento como no código anterior. As linhas `const firstBlock = blocks[0]` / `void firstBlock` são *no-op* e não restauram a ordem antiga.

**Impacto:** `tx/ty` alimenta os testes de sentido de aproximação (`:1493`, `:1548`, `:1595`), `classifyTurn` e `findNearestGroundLane`. Em `rigworld.json` atual não houve divergência nas verificações feitas, mas um objeto editado exatamente sobre um vértice pode mudar de classificação de curva ou de sinal de aproximação. Num canto de 90° sintético o ângulo chega a inverter 90°.

**Correção proposta:** percorrer os blocos por `start` ascendente ou desempatar com `d2 === bestDistSq && i < bestSegIdx`; remover o código morto.

---

### N-07 🟡 — `gridKey` do GPS pode colidir fora de ±32 768 células

**Ficheiro:** `src/systems/GpsSystem.ts:1470`

`(cx + 32768) * 65536 + (cy + 32768)` só é injetivo se ambos os índices estiverem em `[-32768, 32767]`; `cy = 32768` colide com `(cx+1, -32768)`. Com `NODE_CELL = 128` / `SEG_CELL = 256`, o mapa atual dá células máximas ≈910/≈455 — **latente**, não afeta o mundo atual. Qualquer estrada importada/editada com `|x| > ~4,2 M` ou `|y| > ~8,4 M` faria fundir nós/segments não relacionados.

**Correção proposta:** usar chave em string (como `TrafficMath.ts`) ou validar/clamp de células com fallback para varredura linear.

---

### N-08 🟡 — Smoke test espera 2 de 17 texturas e engole o *timeout*

**Ficheiro:** `scripts/smoke-traffic-lights.mjs:31-39`

O teste passou a esperar por `building_crop_wheat` e `building_hypermarket` com `.catch(() => {})` e depois por 400 ms antes de verificar as 17 texturas. Se as restantes ainda estiverem em *streaming*, a asserção falha de forma intermitente; se o carregamento falhar, o *timeout* é silencioso.

**Correção proposta:** esperar explicitamente pelas 17 chaves (ou pelo evento `COMPLETE` do loader) e deixar o *timeout* falhar o teste com mensagem clara.

---

### N-09 🟡 — Seed e patches do prewarm duplicados

**Ficheiros:** `src/scenes/MainScene.ts:677`; `src/world/World.ts:46-48`; `src/world/WorldTerrain.ts:81`

`WorldOverviewCache.prewarm(20260111, DEFAULT_WORLD_LAND_PATCHES)` repete o seed que `WorldTerrain` detém como valor por omissão. Hoje coincidem, mas uma alteração do seed/patches em `WorldTerrain`/`World` cria uma assinatura diferente da usada por `MinimapScene` e desperdiça o *bake* paralelo (e o registo em IndexedDB).

**Correção proposta:** expor `WorldTerrain.DEFAULT_SEED` (ou derivar de `terrain.getSeed()`) e usar a mesma fonte em `MainScene`.

---

## 5. Pontos fortes confirmados

- **Equivalência das indexações espaciais:** comparação do código antigo e novo em `rigworld.json` e em redes geradas (300 ensaios de trânsito, 200 construções de grafo, 2 000 resoluções de rota) — sem divergências funcionais. O AABB é sobre-inclusivo, pelo que nenhum candidato válido é perdido; a poda A* usa `distsbbox + layerPenalty`, limite inferior válido.
- **Geografia:** amostragem de toda a grelha mundial confirmou que `coastMetricFast()` não classifica mal terra/costa como oceano profundo e que `DEEP_LAND_BOXES` devolve valores conservadores.
- **Cache:** assinatura inclui seed, patches, dimensões, config e versão; `worker.terminate()` é chamado em todas as conclusões; IDB fecha em todas as transações.
- **Ordenação do Tier-2:** o pré-aquecimento de oclusão passou a correr depois de `onAllComplete`, com `staticWorldChunks.refreshLoadedTextures()` e atualização de trailers/frota estacionada no mesmo caminho.
- **Documentação:** `agents.md`, changelog e `package.json` estão sincronizados com o código e com os 135 testes.

---

## 6. Validação recomendada após correções

```bash
npm run lint
npm test
npm run build
node scripts/smoke-traffic-lights.mjs   # requer servidor de preview/dev em execução
```

Adicionalmente, verificar manualmente: (a) minimap com `Worker` desativado; (b) recarregamento com IDB aquecida e fria; (c) edição de terreno com `clipWater` e atualização da máscara; (d) chunk com sprites Tier-1 ausentes seguidos de Tier-2.
