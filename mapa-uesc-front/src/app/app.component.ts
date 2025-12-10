import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { HttpClientModule } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MapService, Local } from './map.service';

interface SalaDetalhe {
  andar: string;
  salas: string;
}

interface GrupoLocais {
  categoria: string;
  itens: Local[];
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, HttpClientModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent implements OnInit {
  title = 'mapa-uesc-front';

  menuAberto = true;

  locais: Local[] = [];
  locaisFiltrados: Local[] = [];
  gruposLocais: GrupoLocais[] = [];

  carregando = false;
  erroCarregamento: string | null = null;

  localSelecionado: Local | null = null;
  posicaoModal: { top: string; left: string } = { top: '60%', left: '70%' };

  abaAtual: 'foto' | 'salas' | 'info' = 'foto';

  termoBusca = '';
  mostrarSugestoes = false;

  // popover de hover do pino
  pinHover: Local | null = null;

  // zoom & pan
  zoom = 1;
  readonly minZoom = 1;
  readonly maxZoom = 2.5;
  offsetX = 0;
  offsetY = 0;
  private arrastandoMapa = false;
  private ultimoX = 0;
  private ultimoY = 0;

  constructor(private mapService: MapService) {}

  ngOnInit(): void {
    this.carregarLocais();
  }

  private carregarLocais(): void {
    this.carregando = true;
    this.erroCarregamento = null;

    this.mapService.getLocais().subscribe({
      next: (dados) => {
        this.locais = dados || [];
        this.locaisFiltrados = [...this.locais];
        this.gruposLocais = this.criarGrupos(this.locaisFiltrados);
        this.carregando = false;
      },
      error: (err) => {
        console.error('Erro ao carregar locais', err);
        this.erroCarregamento =
          'Não foi possível carregar os locais. Tente novamente mais tarde.';
        this.carregando = false;
      },
    });
  }

  toggleMenu(): void {
    this.menuAberto = !this.menuAberto;
  }

  /** True se existe um local selecionado E ele ainda está na lista filtrada */
  get localSelecionadoVisivel(): boolean {
    return !!(
      this.localSelecionado &&
      this.locaisFiltrados.some((l) => l.id === this.localSelecionado!.id)
    );
  }

  /** Transform aplicado no mapa (zoom + pan) */
  get estiloTransformMapa() {
    return {
      transform: `translate(${this.offsetX}px, ${this.offsetY}px) scale(${this.zoom})`,
      'transform-origin': 'center center',
    };
  }

  /** Agrupa locais em categorias simples (baseado no nome) */
  private criarGrupos(lista: Local[]): GrupoLocais[] {
    const mapa = new Map<string, Local[]>();

    for (const local of lista) {
      const categoria = this.inferirCategoria(local);

      if (!mapa.has(categoria)) {
        mapa.set(categoria, []);
      }
      mapa.get(categoria)!.push(local);
    }

    // transforma em array para usar no template
    return Array.from(mapa.entries()).map(([categoria, itens]) => ({
      categoria,
      itens,
    }));
  }

  /** Regras simples só para demonstrar categorias */
  private inferirCategoria(local: Local): string {
    const nome = (local.nome || '').toLowerCase();

    if (nome.includes('biblioteca') || nome.includes('pavilhão') || nome.includes('pavilhao')) {
      return 'Prédios Acadêmicos / Esportes';
    }
    if (nome.includes('restaurante') || nome.includes('ru')) {
      return 'Serviços ao Estudante';
    }

    return 'Outros Locais';
  }

  /** Filtra lista e controla exibição do autocomplete */
  filtrarLocais(): void {
    const termo = this.termoBusca.trim().toLowerCase();

    this.mostrarSugestoes = termo.length > 0;

    if (!termo) {
      this.locaisFiltrados = [...this.locais];
      this.gruposLocais = this.criarGrupos(this.locaisFiltrados);
      return;
    }

    this.locaisFiltrados = this.locais.filter((local) => {
      const nome = local.nome?.toLowerCase() || '';
      const desc = local.descricao?.toLowerCase() || '';
      const detalhes = local.detalhesSalas?.toLowerCase() || '';
      return (
        nome.includes(termo) || desc.includes(termo) || detalhes.includes(termo)
      );
    });

    this.gruposLocais = this.criarGrupos(this.locaisFiltrados);

    // se o selecionado saiu do filtro, limpa (remove modal/pino selecionado)
    if (
      this.localSelecionado &&
      !this.locaisFiltrados.some((l) => l.id === this.localSelecionado!.id)
    ) {
      this.localSelecionado = null;
    }
  }

  /** Clique em uma sugestão do autocomplete */
  selecionarSugestao(local: Local): void {
    this.termoBusca = local.nome;
    this.mostrarSugestoes = false;
    this.locaisFiltrados = [local];
    this.gruposLocais = this.criarGrupos(this.locaisFiltrados);
    this.abrirModal(local);
  }

  abrirModal(local: Local, event?: MouseEvent): void {
    this.localSelecionado = local;
    this.pinHover = null; // some o popover ao abrir modal
    this.abaAtual = 'foto';
    this.definirPosicaoModal(event);
  }

  fecharModal(): void {
    this.localSelecionado = null;
  }

  mudarAba(aba: 'foto' | 'salas' | 'info'): void {
    this.abaAtual = aba;
  }

  /** Calcula posição do modal perto do clique ou do pino no mapa */
  private definirPosicaoModal(event?: MouseEvent): void {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const modalWidth = 340;
    const modalHeight = 260;

    let left: number;
    let top: number;

    if (event) {
      // Clique no pino: usa posição do mouse
      left = event.clientX + 16;
      top = event.clientY - modalHeight / 2;
    } else if (this.localSelecionado) {
      // Clique no menu: calcula posição baseada nas coordenadas do local
      const mapContainer = document.querySelector('.map-container') as HTMLElement;
      if (mapContainer) {
        const rect = mapContainer.getBoundingClientRect();
        // Converte coordenadas % do local para pixels na tela
        const pinX = rect.left + (this.localSelecionado.coordenadaX / 100) * rect.width;
        const pinY = rect.top + (this.localSelecionado.coordenadaY / 100) * rect.height;
        left = pinX + 16;
        top = pinY - modalHeight / 2;
      } else {
        // Fallback se não encontrar o container
        left = viewportWidth * 0.7;
        top = viewportHeight * 0.6;
      }
    } else {
      // Fallback padrão
      left = viewportWidth * 0.7;
      top = viewportHeight * 0.6;
    }

    // Ajusta para não sair da tela
    if (left + modalWidth > viewportWidth - 16) {
      left = viewportWidth - modalWidth - 16;
    }
    if (left < 16) {
      left = 16;
    }

    if (top + modalHeight > viewportHeight - 16) {
      top = viewportHeight - modalHeight - 16;
    }
    if (top < 16) {
      top = 16;
    }

    this.posicaoModal = { top: `${top}px`, left: `${left}px` };
  }

  /**
   * Constrói lista de salas a partir da string detalhesSalas.
   * Formato vindo do back (DataLoader):
   * "Térreo|Salas X;1º Andar|Y;2º Andar|Z"
   *  - ";" separa linhas
   *  - "|" separa andar de descrição
   */
  getListaSalas(): SalaDetalhe[] {
    if (!this.localSelecionado || !this.localSelecionado.detalhesSalas) {
      return [];
    }

    return this.localSelecionado.detalhesSalas
      .split(';')
      .map((parte) => parte.trim())
      .filter((parte) => parte.length > 0)
      .map((parte) => {
        const [andar, salas] = parte.split('|');
        return {
          andar: (andar || '').trim(),
          salas: (salas || '').trim(),
        };
      });
  }

  /**
   * Captura coordenadas em % relativas ao container do mapa.
   * OBS: com zoom/pan ativo, prefira usar isso com zoom padrão (resetado).
   */
  capturarCoordenadas(event: MouseEvent): void {
    const container = event.currentTarget as HTMLElement;
    const rect = container.getBoundingClientRect();

    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    const percentX = (x / rect.width) * 100;
    const percentY = (y / rect.height) * 100;

    console.log(
      `Para Java: .setCoordenadaX(${percentX.toFixed(
        2,
      )}); .setCoordenadaY(${percentY.toFixed(2)});`,
    );
  }

  /** Fallback de imagem caso a foto do local não exista */
  onErroImagem(event: Event): void {
    const img = event.target as HTMLImageElement;
    img.src = 'assets/mapa-base.png';
  }

  /** Zoom via botões (+/-) */
  alterarZoom(delta: number): void {
  const novoZoom = Math.min(
    this.maxZoom,
    Math.max(this.minZoom, this.zoom + delta),
  );

  this.zoom = Number(novoZoom.toFixed(2));

  // se voltou para o zoom padrão, recentra o mapa
  if (this.zoom === 1) {
    this.offsetX = 0;
    this.offsetY = 0;
  }
}


  /** Volta visão padrão do mapa */
  resetarVisao(): void {
    this.zoom = 1;
    this.offsetX = 0;
    this.offsetY = 0;
  }

  /** Mouse down para começar a arrastar mapa */
  onMapMouseDown(event: MouseEvent): void {
    // botão esquerdo apenas
    if (event.button !== 0) return;

    // se clicou em um pino, não inicia drag
    const target = event.target as HTMLElement;
    if (target.closest('.map-pin')) {
      return;
    }

    this.arrastandoMapa = true;
    this.ultimoX = event.clientX;
    this.ultimoY = event.clientY;

    const container = event.currentTarget as HTMLElement;
    container.classList.add('dragging');
  }

  /** Mouse move enquanto arrasta mapa */
  onMapMouseMove(event: MouseEvent): void {
    if (!this.arrastandoMapa) return;

    const dx = event.clientX - this.ultimoX;
    const dy = event.clientY - this.ultimoY;

    this.ultimoX = event.clientX;
    this.ultimoY = event.clientY;

    this.offsetX += dx;
    this.offsetY += dy;
  }

  /** Mouse up ou mouse leave: parar de arrastar */
  onMapMouseUp(event?: MouseEvent): void {
    this.arrastandoMapa = false;
    if (event) {
      const container = event.currentTarget as HTMLElement;
      container.classList.remove('dragging');
    }
  }

  /** POPUP do pino (hover) */
  mostrarPopover(local: Local): void {
    this.pinHover = local;
  }

  esconderPopover(): void {
    this.pinHover = null;
  }

  /**
   * Abre o Google Maps em nova aba com rota a pé até o local selecionado.
   * Usa a localização atual do usuário como origem.
   */
  abrirRota(local: Local): void {
    if (!local.latitude || !local.longitude) {
      alert('Coordenadas de rota não disponíveis para este local.');
      return;
    }

    const destino = `${local.latitude},${local.longitude}`;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${destino}&travelmode=walking`;
    window.open(url, '_blank');
  }
}
