# Plano de Implementação — Base & Empresa do Jogador (RigMaster)

> **Estado:** Proposta técnica / Plano de implementação (sem código implementado ainda).  
> **Objetivo:** Substituir o espalhamento de camiões pelo mapa por uma **Base física progressiva** pertencente à empresa do jogador, mantendo intacta a essência de condução e manobra e **sem introduzir despesas recorrentes**.

---

## 1. Princípios e Decisões Fechadas

1. **Empresa com identidade, zero despesas recorrentes:**
   - O jogador passa a poder dar um **nome à sua transportadora** (e opcionalmente sigla/cor de destaque), visível no Perfil e na fachada da Base.
   - **Não existem rendas, salários, impostos nem custos periódicos.** Os únicos gastos continuam a ser os atuais: compra de camiões, combustível, reparações, upgrades, ferries, multas/dedutíveis — e agora o **investimento único** para comprar a Base e cada nova instalação.
2. **Início de carreira sem Base:**
   - No modo Carreira, o jogador começa apenas com o camião inicial (`iveco_daily_4x2`), sem base própria.
   - Ao acumular dinheiro nas primeiras viagens, pode comprar o seu primeiro **Pátio Base (3 lugares)** numa zona estratégica do mapa (ex.: perto do Porto / Zona Industrial).
3. **Evolução progressiva das instalações da Base (por esta ordem):**
   1. **Pátio Inicial (3 vagas):** guarda até 3 camiões da frota em lugares físicos marcados; permite estacionar e trocar de camião no pátio. *(Com expansão opcional de vagas quando a frota crescer além de 3 camiões.)*
   2. **Edifício de Despacho / Operações:** dá acesso completo à lista de missões diretamente a partir da Base, sem precisar de conduzir até ao edifício de despacho de um HUB.
   3. **Garagem / Oficina Própria:** permite reparar e montar upgrades/kits na Base a preços **muito mais acessíveis do que o bónus dos HUBs dominados** (hoje `25%` de desconto em HUB dominado).
   4. **Bombas de Combustível Próprias (fase final):** permite abastecer na Base a preços **muito mais acessíveis do que o bónus dos HUBs dominados** (hoje `20%` de desconto em HUB dominado).
4. **Sem atrelados na Base:**
   - Nesta arquitetura, a Base guarda **apenas camiões/tratores e rígidos** da frota do jogador. O fluxo atual de atrelados gerados por missão nas docas mantém-se inalterado.
5. **Modo Sandbox:**
   - Em *Sandbox*, a Base e todas as instalações podem estar já desbloqueadas por defeito (ou desbloqueáveis gratuitamente a 0 €) para permitir testar tudo livremente.

---

## 2. Economia, Progressão e Balanceamento

### 2.1 Patamares e Custos Sugeridos (Carreira)

| Etapa | Desbloqueio / Capacidade | Custo único sugerido | Vantagem imediata |
|---|---|---:|---|
| **Início** | Sem Base (1 camião inicial) | `0 €` | Foco em aprender rotas, fazer as primeiras entregas e juntar capital. |
| **1. Pátio Base (Nível 1)** | Terreno vedado com **3 vagas de camião** + placa com nome da empresa | `22.000 €` | Permite possuir até 3 camiões guardados na base e trocar fisicamente no pátio. |
| **1b. Expansão de Pátio (Nível 2 / Nível 3)** | `+3` vagas (`6` total) / `+6` vagas (`12` total) | `28.000 €` / `55.000 €` | Acompanha a compra de novos camiões especiais (pesados 8x4, rígidos, etc.). |
| **2. Edifício de Despacho** | Posto de operações na Base | `32.000 €` | Abre o modal de **Missões Regionais** diretamente na Base (sem ir a um HUB). |
| **3. Garagem Própria** | Hangar de manutenção na Base | `48.000 €` | Reparações com **55% de desconto** (vs. 25% num HUB dominado) + acesso total a upgrades/kits. |
| **4. Bombas Privadas** | Ilha de abastecimento (gasóleo + carregador elétrico) na Base | `65.000 €` | Combustível/energia com **45% de desconto** (vs. 20% num HUB dominado). |

> *Nota sobre os descontos:* em `src/systems/GarageSystem.ts`, os valores atuais de HUB dominado são `HUB_DOMINANCE_REPAIR_DISCOUNT = 0.25` e `HUB_DOMINANCE_FUEL_DISCOUNT = 0.20`. Ter `0.55` na Garagem da Base e `0.45` nas Bombas da Base torna os investimentos finais claramente superiores aos HUBs dominados sem tornar a manutenção gratuita (preservando o peso do desgaste/danos).

### 2.2 Regras da Frota com Base e Capacidade de Vagas

- **Camião #1 (inicial):** funciona mesmo sem Base (`owned === false`).
- **Comprar 2.º+ camião num Stand (`DealershipModal`):**
  - Exige que o jogador já tenha **Base comprada** e **pelo menos 1 vaga disponível** (`claimedTrucks.length < baseSlotsCapacity`).
  - Se não tiver Base ou se as vagas estiverem cheias, a UI do Stand indica claramente a razão e oferece botão de atalho para abrir o painel da Base (comprar terreno ou expandir vagas).
- **Onde fica o camião ao ser comprado:**
  - Opção 1: **Entregar na Base** — o novo camião aparece estacionado numa vaga livre do Pátio da Base (em vez de `spec.defaultParkPos` espalhado pelo mapa).
  - Opção 2: **Levantar no Stand agora** — troca logo no Stand e o camião anterior volta/vai para uma vaga livre da Base (ou fica estacionado onde estava se for devolvido depois).
- **Camiões fora da Base:**
  - Quando trocas ou deixas um camião estacionado fora durante uma viagem, ele mantém a última posição real no mundo (`ParkedTruckManager`). Na Base (ou via Frota), podes **Recolher para a Base** para o estacionar numa vaga livre do pátio.

---

## 3. Modelo de Dados & Persistência

### 3.1 Novos Tipos (em `src/systems/BaseSystem.ts` ou integrado em `ReputationSystem.ts`)

```ts
export interface CompanyProfileState {
  name: string;         // ex.: "Transportes Atlântico" (default editável)
  tag: string;          // sigla curta 2-4 letras (ex.: "ATL") para placa/letreiro
  accentColor: string;  // cor principal da empresa (ex.: "#06b6d4")
}

export interface PlayerBaseState {
  owned: boolean;
  yardLevel: 0 | 1 | 2 | 3; // 0 = sem base, 1 = 3 vagas, 2 = 6 vagas, 3 = 12 vagas
  facilities: {
    dispatchOffice: boolean; // Edifício de Missões
    workshopGarage: boolean; // Garagem própria (desconto reparação)
    fuelPumps: boolean;      // Bombas próprias (desconto combustível)
  };
  /** Mapa truckId -> índice da vaga (0..maxSlots-1) atribuída na base */
  assignedSlots: Record<string, number>;
}
```

### 3.2 Persistência & Compatibilidade (`src/systems/SaveManager.ts`)

- Adicionar uma nova chave em `SAVE_KEYS`:
  - `companyBase: 'rigmaster_companyBase'` (inclui `company` + `base`).
- Atualizar `ALLOWED_STORAGE_KEYS`, `exportBundle()` e `importBundle()` para incluir `companyBase` nos backups JSON do jogador (`PlayerProfileModal`).
- **Regra de migração para saves antigos:**
  - Se um jogador carregar um save antigo que já tenha `> 1` camião `claimed` mas ainda não tenha `companyBase` guardado, migrar automaticamente com `owned: true` e `yardLevel` suficiente para acomodar os camiões já adquiridos (ou manter os camiões atuais sem os apagar e permitir transferir para a Base assim que comprada).
- **Registo de despesas em `CareerStats` (`ReputationSystem.ts`):**
  - Adicionar categoria `base` (ou mapear em `other` / nova barra *"Base & Instalações"* no `PlayerProfileModal`) ao contabilizar o custo único de compra e melhorias da Base.

---

## 4. Integração no Mapa & Mundo 2D

### 4.1 Localização da Base no Mapa (`public/assets/maps/rigworld.json` / `WorldObjects.ts`)

- Reservar uma parcela dedicada com acesso rodoviário direto numa zona central/acessível perto do **Porto / Zona Industrial** (onde o jogador começa e onde passa frequentemente), com dimensão aproximada de `~900 × 700 px` (ou maior para até 12 vagas + zonas de circulação).
- **Construção visual progressiva (mesmo terreno no mundo que evolui conforme `PlayerBaseState`):**
  - **Quando `owned === false`:** terreno baldio/estaleiro com placa *"Terreno Industrial Disponível — Compra na Gestão da Empresa / Base"* e zona de interação ao passar lá com o camião.
  - **Nível 1 (`owned === true`):** asfalto/betão, vedação/portão, letreiro com `company.name`, iluminação e **3 baias pintadas no chão** (`parking_slot` numeradas 1–3). Expansões Nível 2/3 revelam as vagas 4–6 e 7–12.
  - **Edifício de Despacho (`dispatchOffice === true`):** edifício modular de escritório no pátio + zona de receção brilhante (reutiliza a mesma lógica visual e de interação de `hub_dispatch`).
  - **Garagem Própria (`workshopGarage === true`):** edifício de oficina/hangar + baia de reparação própria (equivalente a `repair_bay`, com identificador `base_garage` para aplicar o desconto da Base).
  - **Bombas de Combustível (`fuelPumps === true`):** cobertura + ilhas de abastecimento (`fuel_pump` / `base_fuel`) no corredor de saída do pátio, com preço reduzido da Base.

### 4.2 Posicionamento dos Camiões nas Vagas (`ParkedTruckManager.ts` & `TruckCatalog.ts`)

- Definir uma lista ordenada de coordenadas de vaga (`BASE_PARKING_SLOTS`, com `x`, `y`, `angle`, `layer: 0`) alinhadas para estacionar de frente ou marcha-atrás sem colisões entre si.
- Ao guardar/entregar um camião na Base:
  - Atribui-se a primeira vaga livre em `assignedSlots` e atualiza-se `fleet.x`, `fleet.y`, `fleet.angle`, `fleet.locationHub`.
  - O `ParkedTruckManager.syncWithFleet()` renderiza automaticamente os camiões estacionados dentro do teu pátio, respeitando colisões e iluminação noturna.
- **Ao regressar fisicamente ao pátio:** se estacionares o camião ativo dentro de uma vaga livre da Base (ou perto da zona da Base) e trocares de camião, a posição fica guardada nessa vaga exata.

### 4.3 Interações em `MainScene.ts`

- Reaproveitar o padrão já existente de proximidade + tecla **`E`** (e botões contextuais no HUD):
  - **Placa / Portão da Base:** abre o **Modal da Base** (comprar o terreno se ainda não tiver, expandir vagas, construir instalações ou gerir camiões nas vagas).
  - **Edifício de Despacho da Base:** emite `open-base-missions` → abre `MissionsModal` completo (todas as missões regionais disponíveis, sem filtro de um único despacho).
  - **Box da Garagem da Base:** define `nearbyRepairBay = { ..., source: 'base' }` → ao abrir `WorkshopUpgradesModal`, calcula o desconto especial da Base (`55%`) em vez do desconto de HUB (`25%`).
  - **Bombas da Base:** define `nearbyPump = { ..., source: 'base' }` → reduz `fuelPrice` segundo o desconto da Base (`45%`) tanto ao abastecer (`F` / botão de combustível) como no registo económico de gasto.

---

## 5. Interface & Fluxo do Utilizador (UI)

### 5.1 Novo `BaseModal.tsx` (acessível no Menu Principal e no Portão da Base)
- **Secção A — Identidade da Empresa:**
  - Edição do **Nome da Empresa**, sigla e cor (sem custo ou com edição livre sempre que quiser).
- **Secção B — Capacidade do Pátio & Vagas:**
  - Mostra `X / Y vagas ocupadas`, lista cada camião na sua vaga (com estado mecânico/combustível) e botão para *"Recolher para a Base"* se algum camião estiver longe, ou *"Trocar para este camião"* quando estiveres dentro do pátio.
  - Botão de compra inicial do Pátio (3 vagas) ou expansão (6 / 12 vagas).
- **Secção C — Instalações da Base:**
  - Cartões progressivos (desbloqueáveis pela ordem planeada ou como pré-requisito sequencial):
    1. **Edifício de Despacho** (desbloqueia lista de missões na Base)
    2. **Garagem Própria** (desbloqueia reparações/upgrades a -55%)
    3. **Bombas de Combustível** (desbloqueia abastecimento a -45%)
  - *Decisão recomendada:* exigir que a Base esteja comprada para construir qualquer instalação, e opcionalmente manter a ordem sequencial (`Pátio → Despacho → Garagem → Bombas`) para reforçar a progressão.

### 5.2 Ajustes Pontuais em Modais Existentes
- **`PlayerProfileModal.tsx`:** mostrar o nome da empresa no cabeçalho (com atalho para editar) e mostrar o estado/nível da Base nos marcos de carreira.
- **`DealershipModal.tsx`:** mostrar o contador de vagas livres na Base (`Vagas na Base: 1/3`), impedir compra do 2.º+ camião sem Base/vaga livre e enviar novos camiões para a Base em vez de `defaultParkPos`.
- **`WorkshopUpgradesModal.tsx`:** badge claro indicando *"Garagem da Empresa (-55%)"* quando estiver a reparar na própria Base.
- **`WorldMapModal.tsx`:** marcador distinto (ex.: ícone de Sede / Casa com a cor da empresa) a assinalar a Base no mapa estratégico e permitir centrar/marcar rota GPS até à Base com um clique.
- **`GameHUD.tsx`:** mostrar a etiqueta da empresa / indicador *"Na Base: <Nome>"* e prompts contextuais de `E` (Despacho, Garagem, Gerir Base) e `F` (Bomba Privada -45%).

---

## 6. Fases de Execução Recomendadas

1. **Fase 1 — Núcleo de Estado, Economia e Persistência**
   - Criar `BaseSystem.ts` (ou integrar em `ReputationSystem.ts`) com estado da empresa, patamares, custos, descontos e gestão de vagas.
   - Atualizar `EconomyMath.ts` (suporte a desconto da Base para reparações e combustível) e `SaveManager.ts` (persistência + backup + migração segura).
2. **Fase 2 — Mapa, Objetos Progressivos e Física (`rigworld.json` + `WorldObjects.ts`)**
   - Definir o terreno da Base e as coordenadas das vagas no mapa.
   - Renderizar dinamicamente apenas as instalações já compradas (terreno livre → pátio 3 vagas → edifício despacho → garagem → bombas) e invalidar chunks estáticos quando houver upgrade da Base.
3. **Fase 3 — Lógica de Frotas, Vagas e Interações em `MainScene.ts`**
   - Ligar compra no Stand (`acquireTruckFromDealership`) e `ParkedTruckManager` às vagas da Base.
   - Ligar zonas de interação da Base (`open-base-modal`, `open-missions`, `repair_bay` com desconto da Base, `fuel_pump` com desconto da Base).
4. **Fase 4 — Interface React (`BaseModal.tsx` + integrações)**
   - Criar `BaseModal.tsx`, atualizar `PlayerProfileModal`, `DealershipModal`, `WorkshopUpgradesModal`, `WorldMapModal`, `GameHUD` e `App.tsx`.
5. **Fase 5 — Testes Automatizados & Verificação Visual**
   - Expandir `scripts/test-core-systems.ts` (compra de base, limite de 3 vagas, bloqueio sem vaga, descontos de garagem/combustível > HUB dominado, migração de save, 0 despesas recorrentes).
   - Testar fluxo completo em browser (desktop e mobile) desde o camião inicial até às 4 fases da Base.

---

## 7. Questões em Aberto para Confirmar Antes de Codificar

1. **Ordem estrita vs. livre das instalações:** queres que seja obrigatório construir exatamente por ordem (*Pátio → Despacho → Garagem → Bombas*) ou basta ter o Pátio para poder escolher a ordem das 3 instalações?
2. **Localização preferida no mapa:** preferes o terreno da Base na zona central (**Porto / Industrial**) para fácil acesso ao mapa todo, ou noutro ponto específico?
3. **Capacidade máxima:** 3 vagas iniciais chegando depois a 6 e 12 vagas chega, ou preferes outro número (atualmente existem 23 camiões no catálogo)?
