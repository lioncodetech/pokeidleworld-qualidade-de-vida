// O ciclo da loja: sai da caçada, vai ao Mark, vende, reabastece e volta para onde estava.
//
// Tudo aqui foi medido na conta real em 09/10/2026. As quatro medidas que moldaram o codigo:
//
//  - **Falar com NPC exige estar perto.** Clicar por codigo no botao de um NPC distante nao faz
//    nada, mesmo com o botao no DOM e visivel. So o NPC ao lado responde.
//  - **Os botoes de NPC nao dizem quem sao.** O nome e' desenhado no mapa; no DOM todos sao
//    `.npc-plate-btn`. Por isso aqui se tenta falar e se LE o dialogo: o unico que vale e' o que
//    se apresenta como Mark. So se tenta botao "Conversar" — "Usar maquina" e' a slot machine,
//    e apostar por engano seria o pior jeito de descobrir isso.
//  - **Andar por codigo so funciona com a tecla segurada.** `keydown` seguido de `keyup`
//    imediato nao move nada: o `keyup` cancela. Repetindo `keydown` e soltando so no fim, anda
//    um tile por tecla.
//  - **Ir em linha reta ate o alvo trava em parede.** Medido: o personagem encosta no balcao e
//    insiste para sempre. Por isso aqui se anda numa direcao so (o trajeto do mercado ate o Mark
//    e' reto para cima) e se para assim que o mapa deixa de rolar.
//
PPX.modulo(
  { id: 'ciclo', nome: 'Ciclo da loja', atalhos: 'Alt+K roda o ciclo', efeito: false, proprio: false },
  () => {
    const MINHA_VEZ = 'ciclo';

    const PASSO_MS = 130; // entre dois `keydown`; abaixo disto o jogo perde teclas
    const MAX_PASSOS = 60; // teto duro da caminhada, para nunca andar para sempre
    const PARADO_LIMITE = 3; // quantas leituras iguais ate aceitar que bateu na parede

    // Os tetos moram no modulo da loja, que e' quem tem o painel. Um dono so' para o mesmo
    // numero: dois seria o jeito mais facil de comprar pela configuracao errada.
    const tetos = () => globalThis.PPX?.loja?.cfg?.tetos || {};

    // O compasso vem do `pausa.js`, que tem um dono so': a pausa pedida e' o chao, e por cima
    // dela vai um sorteio. Sem o modulo (num teste, por exemplo) espera-se o pedido, e pronto.
    const esperar = (ms) =>
      globalThis.PPX?.pausa ? globalThis.PPX.pausa(ms) : new Promise((r) => setTimeout(r, ms));
    const botoes = () => [...document.querySelectorAll('button')];
    /**
     * Procura um botao do jogo pelo rotulo, nas tres linguas que o jogo tem.
     *
     * O `antigo` so' vale com um nucleo velho, que nao conhece rotulos: atualizar o pacote sem
     * atualizar o nucleo nao pode partir a ferramenta inteira.
     */
    /**
     * O titulo do marcador do mapa e' "Viajar para X" / "Travel to X": confere o verbo pelo
     * rotulo e o destino pelo nome, que o jogo nao traduz.
     */
    const viajaPara = (titulo, destino) => {
      const t = String(titulo || '').trim();
      if (!t.endsWith(destino)) return false;
      const verbo = t.slice(0, t.length - destino.length).trim();
      const ppx = globalThis.PPX;
      return ppx?.eRotulo ? ppx.eRotulo('viajarPara', verbo) : verbo === 'Viajar para';
    };

    const porRotulo = (nome, antigo, { texto = false, comeca = false, raiz = null } = {}) => {
      const ppx = globalThis.PPX;
      if (ppx?.botaoPorRotulo) return ppx.botaoPorRotulo(nome, { texto, comeca, raiz });
      const onde = raiz || document;
      return (
        [...onde.querySelectorAll('button')].find((b) =>
          antigo.test((texto ? b.textContent : b.title) || ''),
        ) || null
      );
    };
    const porTexto = (re) => botoes().find((b) => re.test((b.textContent || '').trim()));

    // --- onde estamos -----------------------------------------------------------------------

    /** "Nível 267 · Shopping" -> "Shopping". E' assim que se sabe para onde voltar. */
    const local = () => {
      const t = document.querySelector('.phud-tloc')?.textContent || '';
      const p = t.split('·');
      return p.length > 1 ? p[p.length - 1].trim() : '';
    };

    // --- caminhar ---------------------------------------------------------------------------

    const COD = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };

    const tecla = (tipo, dir) =>
      dispatchEvent(
        new KeyboardEvent(tipo, {
          key: dir,
          code: dir,
          keyCode: COD[dir],
          which: COD[dir],
          bubbles: true,
          cancelable: true,
        }),
      );

    /**
     * Onde o mapa esta', lido pela soma das posicoes dos NPCs. Nao interessa o valor: interessa
     * que ele muda quando o personagem anda e para de mudar quando ele bate numa parede.
     */
    const posicaoDoMapa = () =>
      [...document.querySelectorAll('.npc-plate-btn')]
        .map((b) => {
          const r = b.getBoundingClientRect();
          return Math.round(r.x) + Math.round(r.y);
        })
        .join(',');

    /**
     * Anda ate `passos` tiles numa direcao, parando sozinho quando o mapa deixa de rolar.
     * Devolve quantos passos tiveram efeito.
     */
    async function andar(dir, passos) {
      let andou = 0;
      let parado = 0;
      let antes = posicaoDoMapa();
      for (let i = 0; i < Math.min(passos, MAX_PASSOS); i += 1) {
        tecla('keydown', dir);
        await esperar(PASSO_MS);
        const agora = posicaoDoMapa();
        if (agora === antes) {
          parado += 1;
          if (parado >= PARADO_LIMITE) break;
        } else {
          parado = 0;
          andou += 1;
        }
        antes = agora;
      }
      tecla('keyup', dir);
      await esperar(300);
      return andou;
    }

    // --- o Mark ------------------------------------------------------------------------------

    const dialogo = () => document.querySelector('.npc-dialog');
    const fecharJanela = async () => {
      const x =
        document.querySelector('.win-overlay .nsh-x') ||
        [...document.querySelectorAll('.win-overlay button')].find(
          (b) => b.textContent.trim() === '×',
        );
      if (x) {
        x.click();
        await esperar(600);
      }
    };

    /**
     * Tenta falar com cada NPC "Conversar" ao alcance e devolve `true` se um deles for o Mark.
     *
     * So "Conversar": "Usar maquina" e' a slot machine, e apostar por engano seria o pior jeito
     * possivel de descobrir que se clicou no NPC errado.
     *
     * Fala com TODOS, do mais perto ao mais longe, e nao so' com os quatro primeiros. O corte em
     * quatro foi medido a falhar em 28/10/2026: no Shopping ha' cinco "Conversar" e o Mark era o
     * quinto por distancia do centro — ficava de fora de todas as tentativas, e o ciclo desistia
     * com "Nao cheguei ao Mark" depois de ter falado com o TM Researcher, o Stone Researcher, o
     * Pokemaniac Trader e o Lead Scientist Trader. Andar nao resolvia: a lista nao depende de
     * onde o personagem esta', e o clique na placa abre o dialogo mesmo com o NPC fora da tela.
     * A ordem por distancia fica, porque acertar na primeira continua a poupar segundos; o que
     * sai e' a desistencia antes de ter tentado. O teto de 12 existe so' para nao varrer um mapa
     * inteiro de NPCs se um dia a tela mostrar dezenas.
     */
    async function acharMark() {
      const alvos = [...document.querySelectorAll('.npc-plate-btn')]
        .filter((b) =>
          globalThis.PPX?.eRotulo
            ? globalThis.PPX.eRotulo('conversar', b.textContent)
            : /Conversar/.test(b.textContent || ''),
        )
        .map((b) => {
          const r = b.getBoundingClientRect();
          const dx = r.x + r.width / 2 - innerWidth / 2;
          const dy = r.y + r.height / 2 - innerHeight / 2;
          return { b, d: Math.hypot(dx, dy) };
        })
        .sort((a, z) => a.d - z.d)
        .slice(0, 12);

      for (const { b } of alvos) {
        b.click();
        await esperar(900);
        const d = dialogo();
        if (d && /\bMark\b/.test(d.innerText || '')) return true;
        if (d) await fecharJanela();
      }
      return false;
    }

    async function abrirLojaDoMark() {
      const b = porTexto(/Abrir Loja/);
      if (!b) return false;
      b.click();
      await esperar(1600);
      return !!document.querySelector('.mks-window');
    }

    // --- estoque ------------------------------------------------------------------------------

    /**
     * Quanto se tem de um item, lido do inventario. `null` quando nao da' para saber — e nao
     * saber inclui o caso real de o jogo mostrar "9999+", que e' um teto de exibicao, nao um
     * numero. Quem nao sabe quanto tem nao compra "a diferenca".
     */
    async function estoque(nome) {
      const inv = porRotulo('inventario', /^Inventário$/);
      if (!inv) return null;
      if (!document.querySelector('.inv-window')) {
        inv.click();
        await esperar(1600);
      }
      const slot = [...document.querySelectorAll('.inv-slot')].find(
        (s) => (s.querySelector('img')?.alt || '').trim() === nome,
      );
      if (!slot) return 0;
      const qty = slot.querySelector('.inv-qty');
      const txt = (qty?.textContent || '1').trim();
      const dica = [qty?.title, qty?.getAttribute?.('aria-label'), qty?.dataset?.tooltip,
        qty?.dataset?.quantity, slot.title, slot.getAttribute?.('aria-label'),
        slot.dataset?.tooltip, slot.dataset?.quantity]
        .find((v) => /\d[\d.,]*/.test(String(v || '')) && !/9999\+/.test(String(v || '')));
      const fonte = /\+/.test(txt) ? dica : txt;
      if (!fonte) return Infinity;
      const v = parseInt(String(fonte).replace(/\D/g, ''), 10);
      return Number.isFinite(v) ? v : null;
    }

    const fecharInventario = async () => {
      const w = document.querySelector('.inv-window');
      if (!w) return;
      const x =
        w.querySelector('.nsh-x') ||
        [...w.querySelectorAll('button')].find((b) => b.textContent.trim() === '×');
      if (x) {
        x.click();
        await esperar(700);
      }
    };

    // --- o ciclo -------------------------------------------------------------------------------

    let rodando = false;
    let pararPedido = false;
    let contar = null;
    const relato = [];
    const nota = (txt) => {
      relato.push(txt);
      if (contar) contar(txt);
      console.log('[ciclo]', txt);
    };

    const esperarAVez = async () => {
      const vez = globalThis.PPX?.vez;
      if (!vez?.pedir) return () => {};
      return vez.pedir(MINHA_VEZ);
    };

    function parar() {
      if (!rodando) return false;
      pararPedido = true;
      nota('Parada solicitada — encerrando a etapa atual com segurança.');
      return true;
    }

    const interrompido = () => pararPedido;

    async function voltarPara(hunt) {
      if (!hunt) return false;
      await fecharInventario();
      await fecharJanela();
      const mapa = porRotulo('mapa', /^Mapa$/);
      if (!mapa) return false;
      mapa.click();
      await esperar(1800);
      /**
       * **O MAPA TEM REGIOES, E SO' A ABERTA ESTA' NO DOM.** Medido na conta do dono em
       * 27/10/2026: com o Kanto a' vista ha' 227 `.hunt-marker`, e nenhum deles e' do Outland —
       * os marcadores das outras regioes nao existem ate' a aba ser aberta.
       *
       * A procura antiga olhava so' para a aba aberta. A cacada do dono e' no Outland, o ciclo
       * voltou ao mapa no Kanto, nao achou, e deixou o personagem parado em Cerulean com a
       * cacada desligada. "Nao achei X no mapa" nao era verdade: era "nao achei nesta aba".
       *
       * As abas sao `.map-plate` dentro de `.map-areas`; `.on` e' a aberta e `.locked` sao as que
       * o nivel ainda nao abriu — essas nem se tentam, clicar nelas nao leva a lado nenhum.
       */
      const procurar = () =>
        [...document.querySelectorAll('.hunt-marker')].find(
          (m) => viajaPara(m.title, hunt) || m.textContent.trim() === hunt,
        );

      let alvo = procurar();
      if (!alvo) {
        const regioes = [...document.querySelectorAll('.map-areas .map-plate')].filter(
          (p) => !String(p.className).includes('locked') && !String(p.className).includes('on'),
        );
        for (const regiao of regioes) {
          regiao.click();
          await esperar(1500);
          alvo = procurar();
          if (alvo) break;
        }
      }
      if (!alvo) {
        nota(`Nao achei "${hunt}" em nenhuma regiao do mapa — voce fica onde esta'.`);
        return false;
      }
      alvo.click();
      await esperar(2500);
      return true;
    }

    /**
     * O ciclo inteiro. Cada etapa confirma que aconteceu antes da proxima: nenhuma delas e'
     * assumida. Se uma falhar, o ciclo para e tenta voltar para a cacada — ficar parado no
     * shopping e' pior do que nao ter saido.
     */
    async function rodar(vender, comprar, diz) {
      if (rodando) return;
      rodando = true;
      pararPedido = false;
      contar = diz || null;
      relato.length = 0;
      let soltar = null;
      const hunt = local();

      try {
        soltar = await esperarAVez();
        if (!soltar) return;
        nota(`Saindo de "${hunt}".`);
        if (interrompido()) return;

        // 1. cidade
        const cerulean = porRotulo('cidade', /^Voltar para Cerulean$/);
        if (!cerulean) {
          nota('Nao achei o botao de voltar para Cerulean. Parei.');
          return;
        }
        cerulean.click();
        await esperar(3000);
        if (interrompido()) return;

        // 1b. a Joy, que fica no caminho. Toda volta a' cidade passa por ela se alguem caiu —
        // uma equipe caida nao sai de Cerulean, e o jogo recusa a viagem sem dizer porque.
        // `curarAqui` nao pede a vez: ela ja' esta' nesta mao, desde o inicio do ciclo.
        const times = globalThis.PPX?.times;
        if (times?.alguemCaido?.()) {
          const falta = await times.curarAqui?.(nota);
          if (falta) nota(falta);
        }

        // 2. protege os itens antes de abrir qualquer tela de venda. Se o Depósito da Família
        // nao confirmar todos os movimentos, o ciclo para aqui: comprar pode esperar; vender um
        // token ou card protegido nao tem volta.
        if (!times?.protegerItensAqui) {
          nota('A ferramenta Times nao sabe proteger itens. Parei antes da venda.');
          return;
        }
        const protecao = await times.protegerItensAqui(nota, interrompido);
        if (interrompido()) return;
        if (!protecao.ok) {
          nota(`Proteção dos itens falhou: ${protecao.erro} Nada foi vendido.`);
          return;
        }
        const pessoais = protecao.pessoais || [];
        nota(
          (protecao.movidos.length
            ? `Protegidos no Depósito da Família: ${protecao.movidos.join(', ')}.`
            : pessoais.length
              ? 'Nada foi para o Depósito da Família.'
              : 'Nenhum item protegido estava na bolsa.') +
            (pessoais.length ? ` Pessoais, ficam na bolsa sem venda: ${pessoais.join(', ')}.` : ''),
        );
        await fecharJanela();

        // 3. mercado
        const mercado = porTexto(/Ir ao Mercado/);
        if (!mercado) {
          nota('Nao achei "Ir ao Mercado". Parei em Cerulean.');
          return;
        }
        mercado.click();
        await esperar(3000);
        if (interrompido()) return;

        // 4. norte ate o Mark — o trajeto e' reto, e a caminhada para sozinha na parede
        let achou = await acharMark();
        for (let tent = 0; !achou && tent < 6; tent += 1) {
          if (interrompido()) return;
          const andou = await andar('ArrowUp', 6);
          if (!andou) break;
          achou = await acharMark();
        }
        if (!achou) {
          nota('Nao cheguei ao Mark. Voltando para a caçada.');
          return;
        }
        if (!(await abrirLojaDoMark())) {
          nota('Falei com o Mark mas a loja nao abriu. Voltando.');
          return;
        }
        nota('Loja aberta.');
        if (interrompido()) return;

        // 5. venda de pokémon e itens
        if (vender) {
          const r = await vender();
          nota(r);
        }
        if (interrompido()) return;

        // 6. compras ate o teto
        // Quem sabe comprar e' a Loja: ela abre o inventario uma vez, compra a diferenca de
        // cada item e confere no fim abrindo outra vez. Antes este laco vivia aqui e abria o
        // inventario duas vezes **por item** — dezoito aberturas para nove itens.
        const loja = globalThis.PPX?.loja;
        if (loja?.abastecer) {
          const r = await loja.abastecer(nota);
          for (const linha of r.relato) nota(linha);
        } else nota('A Loja do Mark nao esta ligada: nao comprei nada.');
      } finally {
        await fecharInventario();
        await fecharJanela();
        const eraHunt = hunt && !/^(Cerulean|Market|Shopping)$/i.test(hunt);
        if (pararPedido) nota('Ciclo parado pelo botão.');
        else if (eraHunt) {
          const voltou = await voltarPara(hunt);
          nota(voltou ? `De volta a "${hunt}".` : 'Nao consegui voltar sozinho.');
        }
        if (soltar) soltar();
        rodando = false;
        pararPedido = false;
        contar = null;
      }
    }

    // A loja publica `comprar` e `venderTudo`; o ciclo so' os encadeia. Se o pacote rodar sem o
    // modulo da loja, o ciclo ainda anda ate la' e abre — so' nao compra nem vende.
    const daLoja = () => globalThis.PPX?.loja || {};

    addEventListener(
      'keydown',
      (e) => {
        if (!e.altKey || e.ctrlKey || e.shiftKey) return;
        if (e.key.toLowerCase() !== 'k') return;
        const alvo = e.target;
        if (alvo && (alvo.isContentEditable || /^(input|textarea|select)$/i.test(alvo.tagName)))
          return;
        e.preventDefault();
        e.stopPropagation();
        const l = daLoja();
        rodar(l.venderTudo || l.venderAgora, l.comprar);
      },
      true,
    );

    // --- agenda ------------------------------------------------------------------------------
    //
    // O calendario e' o mesmo arquivo do pacote do PokePixel, copiado sem alteracao: janelas de
    // horario, filtro de dias e um instante sorteado dentro da janela. A conta nao se reescreve
    // aqui — foi para ter um dono so' que ela saiu de dentro das ferramentas la'.

    const CHAVE_AG = 'lioncode:pokeidleworld:ciclo:agenda';
    let cfgAg = { dias: '', horarios: '' };
    try {
      const cru = localStorage.getItem(CHAVE_AG);
      if (cru) cfgAg = { ...cfgAg, ...JSON.parse(cru) };
    } catch (e) {
      /* fica o padrao: sem agenda */
    }

    let prazo = 0;
    let ultima = 0;

    const gravarAg = () => {
      try {
        localStorage.setItem(CHAVE_AG, JSON.stringify(cfgAg));
      } catch (e) {
        /* janela sem armazenamento: vale so para esta sessao */
      }
    };

    /**
     * Marca a proxima rodada. Reagenda-se sozinha depois de cada uma.
     *
     * O despertador e' um `setTimeout`, e em aba oculta o navegador o estrangula para uma vez
     * por minuto. Para um horario marcado isso basta — perde-se precisao de segundos, nao a
     * rodada. (Para a captura seria fatal, e por isso la' o motor e' um `MutationObserver`.)
     */
    function reagendar() {
      clearTimeout(prazo);
      const ag = globalThis.PPX?.agenda;
      if (!ag || !ag.valida?.(cfgAg)) return;
      const espera = ag.esperaDaAgenda(cfgAg, ultima);
      if (espera === null) return;
      prazo = setTimeout(async () => {
        ultima = Date.now();
        const l = globalThis.PPX?.loja || {};
        await rodar(l.venderTudo || l.venderAgora, l.comprar);
        reagendar();
      }, espera);
    }

    /**
     * O editor de agenda, para o painel da loja encaixar. O desenho e' do calendario, nao daqui:
     * o campo de dias vem dele, e o de horarios entra dentro do corpo que ele abre — assim a
     * parte de configurar abre e fecha inteira, em vez de meia dentro e meia fora.
     */
    function controlesDaAgenda(aoMudar) {
      const ag = globalThis.PPX?.agenda;
      if (!ag?.montarControles) return null;

      const horarios = document.createElement('input');
      horarios.type = 'text';
      horarios.placeholder = '08:00-09:00, 20:00-21:00';
      horarios.value = cfgAg.horarios || '';
      horarios.title = 'Janelas de horário. O ciclo roda uma vez dentro de cada uma.';
      horarios.style.width = '100%';
      horarios.style.minWidth = '190px';

      const editor = ag.montarControles({
        resumoDe: (dias) => ag.resumo({ dias, horarios: horarios.value.trim() }),
      });
      if (!editor) return null;
      // Tambem atualiza as listas e o resumo visivel do botao. Atribuir somente ao hidden deixava
      // o botao sem texto, fazendo a configuracao parecer indisponivel.
      editor.escrever(cfgAg.dias || '');

      const linha = document.createElement('div');
      linha.className = 'ljx-l';
      const rot = document.createElement('span');
      rot.textContent = 'Horários';
      linha.append(rot, horarios);
      editor.corpo.appendChild(linha);

      const guardar = () => {
        cfgAg.dias = editor.campo.value.trim();
        cfgAg.horarios = horarios.value.trim();
        gravarAg();
        reagendar();
        if (aoMudar) aoMudar(ag.resumo(cfgAg) || 'sem agenda');
      };
      editor.campo.addEventListener('change', guardar);
      horarios.addEventListener('change', guardar);
      horarios.addEventListener('input', guardar);
      return editor;
    }

    reagendar();

    globalThis.PPX = globalThis.PPX || {};
    globalThis.PPX.ciclo = {
      rodar,
      parar,
      rodando: () => rodando,
      andar,
      acharMark,
      estoque,
      local,
      relato,
      cfgAg,
      reagendar,
      controlesDaAgenda,
      proxima: () => {
        const ag = globalThis.PPX?.agenda;
        if (!ag?.valida?.(cfgAg)) return '';
        return ag.resumo(cfgAg);
      },
    };

    if (typeof module !== 'undefined' && module.exports)
      module.exports = { rodar, parar, rodando: () => rodando, andar, acharMark, estoque, local, voltarPara };
  },
);
