# RigMaster — Checklist de Sons Personalizados

Este ficheiro serve de **lista de referência e checklist** de todos os efeitos sonoros e loops suportados pelo motor de áudio híbrido (`src/systems/AudioEngine.ts`).

> **Regra de Fallback Automático:**  
> Qualquer som cuja entrada em `public/assets/audio/audio-manifest.json` esteja a `null` (ou cujo ficheiro falhe ao carregar) continua a funcionar normalmente através do **sintetizador Web Audio API** integrado — sem erros `404` na consola. Podes ir adicionando os teus ficheiros aos poucos, um de cada vez.

---

## Como adicionar um som personalizado (3 passos)

1. **Coloca o ficheiro** na pasta `public/assets/audio/` seguindo a estrutura sugerida abaixo (formatos suportados pelo browser: **`.ogg`**, **`.mp3`** ou **`.wav`**; recomenda-se **`.ogg`** ou **`.mp3`** a 44.1 kHz para carregamento rápido).
2. **Ativa a entrada** em `public/assets/audio/audio-manifest.json`, trocando `null` pelo caminho relativo (por exemplo: `"trailer_couple": "sfx/trailer_couple.ogg"`).
3. **Marca `[x]`** na checklist abaixo para manter o registo atualizado do que já está personalizado.

> **Dica para Loops (Motor, Sirenes, Chuva):**  
> Corta os loops em pontos de passagem por zero (*zero-crossing*) ou aplica um micro *crossfade* de ~30 ms entre o fim e o início (ex.: no Audacity com *Crossfade Clips*) para evitar estalidos quando o som repete.

---

## Checklist de Sons (12 / 31 personalizados)

### 1. Motor do Camião (`public/assets/audio/engine/` ou `/assets/aistudio/`)
*O motor suporta um sistema multi-banda real de 7 faixas de RPM (`500` a `3700` RPM) + camada de escape em ralenti + arranque/paragem (`engine_start` / `engine_stop`), com crossfade equal-power automático e pitch proporcional conforme as RPM da caixa de 6 velocidades. Também mantém compatibilidade com o modo legado de 3 camadas (`engine_idle`, `engine_low`, `engine_high`).*

| Estado | ID no Manifesto | Ficheiro Configurado / Sugerido | Tipo | Duração Sugerida | Quando toca / Comportamento | Fallback Web Audio |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| [ ] | `engine_idle` | `engine/engine_idle.ogg` | Loop | 3–6 s | Ralenti diesel legado (usado se multi-RPM ausente) | Oscilador *sawtooth* filtrado |
| [ ] | `engine_low` | `engine/engine_low.ogg` | Loop | 3–5 s | Baixas rotações legado | Oscilador *sawtooth* filtrado |
| [ ] | `engine_high` | `engine/engine_high.ogg` | Loop | 3–5 s | Altas RPM legado | Oscilador *sawtooth* filtrado |
| [x] | `engine_exhaust_idle` | `/assets/aistudio/Engine_exhaust_idle_76274621.mp3` | Loop | 5–8 s | Camada grave de escape em ralenti e baixas RPM | Mistura com 500 RPM |
| [x] | `engine_rpm_500` | `/assets/aistudio/500rpm_757dd5d8.mp3` | Loop | 5–10 s | Banda diesel 500 RPM (ralenti) | Oscilador *sawtooth* filtrado |
| [x] | `engine_rpm_1000` | `/assets/aistudio/1000rpm_9f2c8568.mp3` | Loop | 5–10 s | Banda diesel 1000 RPM | Oscilador *sawtooth* filtrado |
| [x] | `engine_rpm_1500` | `/assets/aistudio/1500rpm_cf3577f5.mp3` | Loop | 5–10 s | Banda diesel 1500 RPM | Oscilador *sawtooth* filtrado |
| [x] | `engine_rpm_2000` | `/assets/aistudio/2000rpm_406b5cb0.mp3` | Loop | 5–10 s | Banda diesel 2000 RPM | Oscilador *sawtooth* filtrado |
| [x] | `engine_rpm_2500` | `/assets/aistudio/2500rpm_931ec5df.mp3` | Loop | 5–10 s | Banda diesel 2500 RPM | Oscilador *sawtooth* filtrado |
| [x] | `engine_rpm_3000` | `/assets/aistudio/3000rpm_a0222945.mp3` | Loop | 5–10 s | Banda diesel 3000 RPM | Oscilador *sawtooth* filtrado |
| [x] | `engine_rpm_3700` | `/assets/aistudio/3700rpm_2d5447b4.mp3` | Loop | 5–10 s | Banda diesel 3700 RPM (carga máxima) | Oscilador *sawtooth* filtrado |
| [x] | `engine_start` | `/assets/aistudio/engine_ON_d4599d88.mp3` | One-shot | 2–3 s | Ao ligar ignição / assumir camião | Arranque diesel sintético |
| [x] | `engine_stop` | `/assets/aistudio/engine_OFF_63bf4ad1.mp3` | One-shot | 2–3 s | Ao desligar ignição ou ficar sem combustível | Paragem diesel sintética |

---

### 2. Caixa de Velocidades & Travões (`public/assets/audio/sfx/`)
*A caixa automática virtual (6 mudanças + Marcha-Atrás) deteta subidas/reduções automaticamente, provoca uma breve quebra de RPM no motor e dispara o som de engate.*

| Estado | ID no Manifesto | Ficheiro Sugerido | Tipo | Duração Sugerida | Quando toca / Comportamento | Fallback Web Audio |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| [ ] | `gear_shift_up` | `sfx/gear_shift_up.ogg` | One-shot | 0.25–0.5 s | Subida de mudança (estalido mecânico + leve sopro pneumático) | Clique mecânico + sopro curto |
| [ ] | `gear_shift_down` | `sfx/gear_shift_down.ogg` | One-shot | 0.25–0.5 s | Redução de mudança (downshift) | Clique grave + sopro curto |
| [ ] | `air_brake_release` | `sfx/air_brake_release.ogg` | One-shot | 0.35–0.8 s | Ao libertar travões de ar após paragem / reboque | Ruído branco filtrado (*psshh*) |
| [x] | `reverse_beep` | `/assets/aistudio/REVERSE_54ff7c8b.mp3` | Loop / One-shot | 0.2–8 s | Aviso sonoro contínuo (loop automático se > 1s) ou bip a cada 0.65 s em marcha-atrás | Beep sinusoidal 1050 Hz |

---

### 3. Engate & Desengate de Atrelado (`public/assets/audio/sfx/`)

| Estado | ID no Manifesto | Ficheiro Sugerido | Tipo | Duração Sugerida | Quando toca / Comportamento | Fallback Web Audio |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| [ ] | `trailer_couple` | `sfx/trailer_couple.ogg` | One-shot | 0.5–1.2 s | Engate da quinta roda (tranca metálica + mangueiras de ar) | Impacto metálico + sopro de ar |
| [ ] | `trailer_decouple` | `sfx/trailer_decouple.ogg` | One-shot | 0.4–1.0 s | Desengate do atrelado (destrancar pino + descarga de ar) | Descarga de ar + destrancar |

---

### 4. Abastecimento, Oficina & Impactos (`public/assets/audio/sfx/`)

| Estado | ID no Manifesto | Ficheiro Sugerido | Tipo | Duração Sugerida | Quando toca / Comportamento | Fallback Web Audio |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| [ ] | `refuel_loop` | `sfx/refuel_pump.ogg` | One-shot | 0.4–1.0 s | Pulsos de abastecimento na bomba de combustível | Rampa sinusoidal 600–900 Hz |
| [ ] | `ui_success` | `sfx/ui_success.ogg` | One-shot | 0.3–0.8 s | Fim de abastecimento, entrega concluída ou chegada GPS | Sinal sonoro ascendente |
| [ ] | `repair_wrench` | `sfx/repair_wrench.ogg` | One-shot | 0.5–1.0 s | Reparação de peças ou oficina (chave pneumática) | Sequência de 3 pulsos rápidos |
| [ ] | `collision_impact` | `sfx/collision_impact.ogg` | One-shot | 0.3–0.8 s | Colisão do camião/atrelado (volume escala com a força) | Batida grave (*triangle* 125→38 Hz) |
| [ ] | `fragile_break` | `sfx/fragile_break.ogg` | One-shot | 0.3–0.7 s | Som extra quando uma carga frágil sofre danos num choque | Estilhaçar agudo sintético |

---

### 5. Trânsito, Buzinas & Emergência (`public/assets/audio/traffic/`)

| Estado | ID no Manifesto | Ficheiro Sugerido | Tipo | Duração Sugerida | Quando toca / Comportamento | Fallback Web Audio |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| [x] | `horn_truck` | `/assets/aistudio/Horn_1dd5c808.mp3` | Hold / One-shot | 0.4–6 s | Buzina pneumática de camião (tecla H / botão HUD com suporte a manter premido + trânsito IA) | Dois osciladores graves |
| [ ] | `horn_car` | `traffic/horn_car.ogg` | One-shot | 0.25–0.6 s | Buzina de automóvel ligeiro no trânsito IA | Dois osciladores médios |
| [ ] | `horn_van` | `traffic/horn_van.ogg` | One-shot | 0.3–0.6 s | Buzina de carrinha / furgão no trânsito IA | Dois osciladores médio-graves |
| [ ] | `siren_police` | `traffic/siren_police.ogg` | Loop | 2–4 s | Sirene contínua de viatura de polícia (atenuada pela distância) | Sirene hi-lo sintética |
| [ ] | `siren_ambulance` | `traffic/siren_ambulance.ogg` | Loop | 2–4 s | Sirene contínua de ambulância europeia (atenuada pela distância) | Sirene dois tons sintética |

---

### 6. Clima & Ambiente (`public/assets/audio/weather/`)

| Estado | ID no Manifesto | Ficheiro Sugerido | Tipo | Duração Sugerida | Quando toca / Comportamento | Fallback Web Audio |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- |
| [ ] | `weather_thunder` | `weather/thunder.ogg` | One-shot | 2.5–5.0 s | Trovão sincronizado com relâmpagos em tempestade | Ruído castanho + sub-grave |
| [ ] | `weather_rain_loop` | `weather/rain_loop.ogg` | Loop | 5–10 s | Som contínuo de chuva na cabina (volume escala com intensidade) | Silencioso por omissão |

---

## Onde encontrar bons sons (Gratuitos e Pagos)

### Gratuitos (CC0 / Royalty-Free)
- **Freesound.org** — A maior biblioteca comunitária de gravações reais (procurar com filtro de licença *Creative Commons 0* para uso sem restrições). Ótimo para *"diesel truck idle"*, *"air brake hiss"*, *"truck gear shift"*, *"fifth wheel lock"*, *"air horn"*, *"rain inside car"*.
- **Pixabay Sound Effects** (`pixabay.com/sound-effects/`) — Gratuito para uso pessoal e comercial sem atribuição obrigatória; excelente para trovões, chuva, impactos, chaves pneumáticas e buzinas.
- **Mixkit** (`mixkit.co/free-sound-effects/`) — Efeitos já limpos e masterizados (prontos a usar sem edição pesada), bom para notificações de UI, trânsito e clima.
- **OpenGameArt.org** & **Kenney.nl** (`kenney.nl/assets`) — Packs gratuitos CC0 pensados especificamente para jogos (bons para UI, impactos e efeitos mecânicos).
- **BBC Sound Effects** (`sound-effects.bbcrewind.co.uk`) — Arquivo imenso de gravações reais de veículos pesados, motores diesel, portos e tempestades (gratuito para uso pessoal/educativo; licença paga se for comercial).

### Opções Pagas / Profissionais (muito realistas para simuladores)
- **Boom Library / Sonniss (GDC Free Bundles)** — A Sonniss disponibiliza todos os anos packs gratuitos enormes da GDC com gravações profissionais (incluindo motores, camiões e ambientes) com licença comercial livre de royalties.
- **Epidemic Sound / Artlist / ZapSplat** — Planos acessíveis (o ZapSplat tem também tier gratuito) com bibliotecas muito completas de veículos pesados e mecânica.
- **A Sound Effect** (`asoundeffect.com`) — Loja especializada em packs dedicados (ex.: packs completos gravados diretamente em camiões diesel com múltiplas faixas de RPM, caixa de velocidades e travões pneumáticos).

### Ferramentas gratuitas para cortar/converter
- **Audacity** (gratuito) — Ideal para cortar loops, remover ruído de fundo, normalizar volume (`-3 dB` a `-1 dB`) e exportar diretamente em `.ogg` (qualidade 5–6) ou `.mp3` (128–160 kbps).
