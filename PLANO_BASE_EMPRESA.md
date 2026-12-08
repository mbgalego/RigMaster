# Plano de Implementação — Base & Empresa do Jogador (RigMaster)

> **Estado:** Plano finalizado e aprovado — em implementação.  
> **Objetivo:** Substituir o espalhamento de camiões pelo mapa por uma **Base física progressiva** pertencente à empresa do jogador, começando num lote compacto que cresce fisicamente fase a fase (via objetos `compound` editáveis no mapa), mantendo intacta a essência de condução/manobra e **sem introduzir despesas recorrentes**.

---

## 1. Princípios e Decisões Confirmadas

1. **Empresa com identidade, zero despesas recorrentes:**
   - O jogador dá um **nome à sua transportadora**, sigla (`2–4` letras) e cor de destaque, visíveis no Perfil, no Mapa Estratégico e na placa/fachada da Base.
   - **Não existem rendas, salários, impostos nem custos periódicos.** Os únicos custos da Base são investimentos únicos ao comprar o terreno, expandir vagas ou construir instalações (além de taxa opcional de reboque quando se pede para recolher à Base um camião deixado longe no mapa em modo Carreira).
2. **Início de carreira sem Base (`owned === false`):**
   - No modo Carreira, o jogador começa com o camião inicial (`iveco_daily_4x2`), sem base própria.
   - Existe no mapa um pequeno **terreno industrial disponível** junto à estrada arterial sul do Porto/Spawn (`x ≈ 6660, y ≈ 5380`), assinalado com placa e zona de interação.
3. **Ordem livre após compra do Pátio Base:**
   - Ao comprar o **Pátio Inicial (Nível 1, 3 vagas)** por `22.000 €`, o jogador desbloqueia em **qualquer ordem** a construção das 3 instalações da empresa:
     - **Edifício de Despacho (`32.000 €`):** habilita aceitar/iniciar missões diretamente a partir da Base.
     - **Garagem Própria (`48.000 €`):** reparações com **55% de desconto** + acesso completo a upgrades e kits.
     - **Bombas Privadas (`42.000 €`):** abastecimento/carregamento rápido elétrico com **55% de desconto**.
4. **Menu de Missões vs. Despacho na Base (Carreira):**
   - O botão de **Missões no Menu** continua a abrir e listar **todas as missões regionais** do mapa (com filtros, recompensas, distâncias e botão de marcar rota no GPS), mas **no modo Carreira não permite iniciar uma missão à distância**.
   - Em Carreira, para **aceitar/iniciar** uma nova missão, o jogador tem de conduzir até ao **Despacho de um HUB** (`hub_dispatch`) ou até ao **Edifício de Despacho da própria Base** (quando construído).
   - Em *Sandbox*, iniciar missões a partir de qualquer lugar mantém-se livre.
5. **Troca de camiões & entregas de Stand sempre na Base (Carreira):**
   - Em Carreira, a troca física entre camiões da frota faz-se na Base (estacionando junto a outro camião no pátio ou via painel da Base enquanto o camião ativo estiver no pátio).
   - Ao comprar um 2.º+ camião num **Stand (`DealershipModal`)**, em Carreira é obrigatório ter Base comprada e **pelo menos 1 vaga livre**. O camião adquirido é sempre **entregue numa vaga livre da Base** (com opção de assumir o volante na entrega na Base ou manter o camião atual e ir depois à Base).
   - Camiões deixados fora da Base podem ser trazidos de volta com **"Recolher para a Base"** pagando uma taxa de reboque em Carreira (`500 € + 25 €/km`, mínimo `1.200 €`, exigindo sem atrelado e sem missão ativa; gratuito em Sandbox).
6. **Evolução física progressiva (`compound` pré-programado e editável):**
   - A Base **não começa como um terreno gigante vazio**. Cada combinação de `yardLevel (0..4)` + instalações (`dispatchOffice`, `workshopGarage`, `fuelPumps`) gera um objeto `compound` (`wo_player_base`) de dimensão crescente ancorado pelo portão norte junto à estrada (`y ≈ 5230`):
     - **Fase 0 (`owned === false`):** lote compacto de terra/vedação (`~440 × 300 px`) com placa de venda.
     - **Nível 1 (`3` vagas):** pátio asfaltado (`~580 × 440 px`) com 3 baias pintadas e portão.
     - **Nível 2 (`6` vagas):** ampliação para `~820 × 520 px`.
     - **Nível 3 (`12` vagas):** ampliação para `~1080 × 680 px`.
     - **Nível 4 Mega Parque (`24` vagas):** ampliação para `~1380 × 940 px` (comporta toda a frota atual de 23 camiões + 1 vaga de reserva).
   - Quando o jogador constrói **Despacho**, **Garagem** ou **Bombas**, os respetivos módulos anexos são montados ao redor do pátio em tempo real, atualizando colisões e chunks estáticos. Todos os patamares ficam pré-programados como `compound` em `src/world/rigworld.json` / `src/data/editorCatalog.ts` e são editáveis no Editor de Mundo.
7. **Sem atrelados na Base & Isolamento Carreira vs. Sandbox:**
   - A Base guarda apenas camiões/tratores e rígidos. Atrelados de missão continuam nos respetivos HUBs/docas.
   - O estado de Base no modo **Sandbox** é totalmente isolado da Carreira (em Sandbox a Base está no **Nível 4 com todas as 3 instalações ativas a 0 €** sem alterar o `localStorage` da Carreira).

---

## 2. Economia, Progressão e Balanceamento

### 2.1 Patamares, Capacidade e Custos (Carreira)

| Etapa | Desbloqueio / Capacidade | Custo único | Vantagem imediata |
|---|---|---:|---|
| **Fase 0 (Início)** | Sem Base (1 camião inicial) | `0 €` | Foco em aprender rotas, cumprir primeiras entregas e juntar capital. |
| **Pátio Base — Nível 1** | Terreno vedado (`~580 × 440 px`) com **3 vagas** + placa da empresa | `22.000 €` | Desbloqueia compra de novos camiões (entregues na Base), troca de frota e construção das instalações. |
| **Expansão — Nível 2** | Pátio médio (`~820 × 520 px`) com **6 vagas** total | `28.000 €` | Amplia o parque para novos camiões especiais (6×4, rígidos, etc.). |
| **Expansão — Nível 3** | Pátio grande (`~1080 × 680 px`) com **12 vagas** total | `55.000 €` | Comporta frota regional completa (pesados 8×4, betoneira, basculante, etc.). |
| **Expansão — Nível 4 (Mega Parque)** | Complexo logístico (`~1380 × 940 px`) com **24 vagas** total | `85.000 €` | Comporta todos os 23 modelos do catálogo + 1 vaga livre para manobra/troca. |
| **Edifício de Despacho** *(ordem livre após Nível 1)* | Ala de operações na Base | `32.000 €` | Permite **aceitar e iniciar missões** diretamente na Base (dispensa ir a um HUB). |
| **Garagem Própria** *(ordem livre após Nível 1)* | Hangar de manutenção na Base | `48.000 €` | **55% de desconto em reparações** (vs. 25% em HUB dominado) + acesso completo a upgrades/kits. |
| **Bombas Privadas** *(ordem livre após Nível 1)* | Cobertura de abastecimento (gasóleo + carregador elétrico rápido) | `42.000 €` | **55% de desconto em combustível/energia** (vs. 20% em HUB dominado). |

### 2.2 Regras da Frota, Troca e Recolha

- **Camião #1 (inicial):** funciona mesmo sem Base (`owned === false`).
- **Comprar 2.º+ camião (`DealershipModal`):**
  - Em Carreira exige `base.owned === true` e `usedSlots < capacity` (caso contrário o Stand bloqueia a compra e oferece atalho direto para abrir o painel da Base).
  - Ao confirmar a compra, o camião é sempre entregue numa vaga livre da Base (`BaseSystem.assignSlot`).
- **Troca física na Base (`trySwapTruck` / `BaseModal`):**
  - Em Carreira, se o jogador estiver com o camião atual dentro da área da Base (ou junto a um camião estacionado na Base), pode trocar entre os camiões da frota estacionados no pátio.
- **Recolha por reboque (`recoverTruckToBase`):**
  - Se um camião estiver estacionado fora da Base, pode ser recolhido para uma vaga livre da Base (Carreira: taxa `500 € + 25 €/km`, mínimo `1.200 €`, bloqueado se houver atrelado acoplado ou missão ativa; Sandbox: `0 €`).

---

## 3. Modelo de Dados & Persistência

### 3.1 Tipos Principais (`src/systems/BaseSystem.ts`)

```ts
export type BaseYardLevel = 0 | 1 | 2 | 3 | 4;

export interface CompanyProfileState {
  name: string;         // default: "Transportes Atlântico"
  tag: string;          // 2-4 chars (default: "ATL")
  accentColor: string;  // hex color (default: "#06b6d4")
}

export interface PlayerBaseState {
  owned: boolean;
  yardLevel: BaseYardLevel; // 0 = sem base (0), 1 = 3, 2 = 6, 3 = 12, 4 = 24 vagas
  facilities: {
    dispatchOffice: boolean;
    workshopGarage: boolean;
    fuelPumps: boolean;
  };
  /** Mapa truckId -> índice da vaga (0..maxSlots-1) atribuída na base */
  assignedSlots: Record<string, number>;
}
```

### 3.2 Persistência, Economia e Migração

- **`src/systems/SaveManager.ts`:**
  - Nova chave `SAVE_KEYS.companyBase = 'rigmaster_companyBase'` incluída em `ALLOWED_STORAGE_KEYS` para suporte automático de backup export/import JSON.
- **`src/systems/ReputationSystem.ts`:**
  - Nova categoria de despesa `'base'` em `ExpenseCategory` (`expensesByCategory.base`) mostrada no `PlayerProfileModal` como *"Base & Instalações"*.
  - `resetCareerProgress()` limpa `SAVE_KEYS.companyBase` e repõe o estado da empresa/base para `owned: false`.
  - Migração segura para saves antigos: se um save de Carreira já tiver `> 1` camião `claimed` sem `companyBase` gravado, inicializa automaticamente a Base com `yardLevel` suficiente para acomodar os camiões existentes (atribuindo vagas e mantendo posições consistentes).

---

## 4. Integração no Mapa & Mundo 2D (`src/world/rigworld.json`)

### 4.1 Localização & Âncora Progressiva

- Parcela plana junto à estrada arterial sul do Porto / Spawn (`x = 6660`, portão norte ancorado em `y ≈ 5230`, ligando à estrada `y = 5120`).
- O objeto principal na cena é um `compound` (`id: 'wo_player_base'`, `params.isPlayerBase = true`) cujo layout é gerado dinamicamente por `src/world/BaseLayout.ts` mantendo **fixo o ponto do portão norte no mundo** (para que o acesso rodoviário nunca desalinhe ao evoluir do Nível 0 até ao Nível 4, e respeitando deslocamentos/rotações feitos no `EditorScene`).
- Correção estrutural em `WorldObjects.ts`: `get gasPumps()` passa a extrair bombas (`type === 'gas_pump'`) também dentro de objetos `compound` (alinhado com `repairBays`), e `repairBays` expõe `isBaseGarage?: boolean`.

### 4.2 Posicionamento nas Vagas & Editor

- `BaseLayout.ts` calcula em coordenadas locais do compound e projeta para coordenadas de mundo todas as vagas (`1..24`), a zona do **Portão**, a zona do **Despacho**, a baia da **Garagem** e as **Bombas**.
- Presets da Base (Fase 0, Nível 1, Nível 2, Nível 3, Nível 4 completo) disponíveis no catálogo do `EditorScene` (`src/data/editorCatalog.ts`).
- Qualquer upgrade ou edição do nome da empresa atualiza `wo_player_base` em memória, incrementa `WorldObjects.version`, reconstrói corpos físicos locais e limpa `StaticWorldChunks` + `ParkedTruckManager.syncWithFleet()`.

### 4.3 Interações em `MainScene.ts`

- **Portão / Placa da Base (`E`):** abre o `BaseModal` (comprar lote, expandir vagas, construir instalações, recolher/trocar camião).
- **Edifício de Despacho da Base (`E`):** abre `MissionsModal` em modo `'base'`, permitindo aceitar/iniciar qualquer missão elegível a partir da Base.
- **Box da Garagem da Base (`E`):** abre `WorkshopUpgradesModal` com `source: 'base'` (`55%` desconto em reparações + acesso completo a upgrades/kits).
- **Bombas da Base (`F`):** abastece gasóleo / carregamento elétrico rápido com `55%` de desconto.

---

## 5. Interface React (`BaseModal.tsx` & Modais Existentes)

- **`BaseModal.tsx`:** gestão da identidade da empresa, progresso visual e compra/expansão do pátio (`3 → 6 → 12 → 24` vagas), cartões das 3 instalações em ordem livre após Nível 1, e tabela/lista de vagas ocupadas com ações de *"Trocar"* (na Base) e *"Recolher para a Base"* (com cálculo da taxa de reboque).
- **`MissionsModal.tsx`:** o Menu abre todas as missões disponíveis para consulta e marcação de GPS, exibindo aviso claro e botão de rota até ao Despacho/Base mais próximo quando aberto fora de um Despacho em modo Carreira.
- **`DealershipModal.tsx`:** mostra contador de vagas na Base, bloqueia 2.º+ compra sem Base/vaga livre em Carreira e envia sempre o novo camião para uma vaga livre da Base.
- **`WorkshopUpgradesModal.tsx`:** destaque *"Garagem da Empresa (-55%)"* ao reparar na Base.
- **`PlayerProfileModal.tsx`:** mostra nome/sigla/cor da empresa, nível da Base e barra de despesa *"Base & Instalações"*.
- **`WorldMapModal.tsx` & `GpsSystem.ts`:** marcador destacado para a Sede/Base do jogador com GPS direto em 1 clique.
- **`GameHUD.tsx` & `App.tsx`:** item *"Empresa & Base"* no Menu Principal, prompts contextuais de `E`/`F` na Base e bloqueio/orientação limpa ao tentar iniciar missão pelo Menu em Carreira.

---

## 6. Fases de Execução

1. **Fase 1 — Núcleo de Estado, Economia e Persistência (`BaseSystem.ts`, `SaveManager.ts`, `ReputationSystem.ts`).**
2. **Fase 2 — Layout Progressivo, `WorldObjects.ts`, `rigworld.json`, `World.ts` e `editorCatalog.ts`.**
3. **Fase 3 — Lógica de Frotas, Entrega na Base, GPS e Interações em `MainScene.ts` / `ParkedTruckManager.ts`.**
4. **Fase 4 — Interface React (`BaseModal.tsx`, `MissionsModal.tsx`, `DealershipModal.tsx`, `WorkshopUpgradesModal.tsx`, `PlayerProfileModal.tsx`, `WorldMapModal.tsx`, `GameHUD.tsx`, `App.tsx`).**
5. **Fase 5 — Testes Automatizados (`test-phase1-systems.ts` e `test-core-systems.ts`), Build, Lint & Verificação em Browser.**
