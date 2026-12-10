import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, Club, Player, Replacement, Stats } from './api.service';

const POSITION_GROUPS: Record<string, string> = {
  Goalkeeper: 'gk',
  'Centre-Back': 'def',
  'Left-Back': 'def',
  'Right-Back': 'def',
  'Defensive Midfield': 'mid',
  'Central Midfield': 'mid',
  'Attacking Midfield': 'mid',
  'Left Midfield': 'mid',
  'Right Midfield': 'mid',
  'Left Winger': 'att',
  'Right Winger': 'att',
  'Centre-Forward': 'att',
  'Second Striker': 'att',
};

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  stats: Stats | null = null;
  darkMode = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
  clubs: Club[] = [];
  players: Player[] = [];
  replacements: Replacement[] = [];

  selectedClub = '';
  selectedPlayer = '';
  budget = 50_000_000;

  loadingStats = true;
  loadingPlayers = false;
  loadingReplacements = false;
  hasSearched = false;
  importing = false;
  importMessage = '';
  error = '';

  constructor(private api: ApiService) {}

  ngOnInit(): void {
    this.loadStats();
    this.api.getClubs().subscribe({
      next: (clubs) => (this.clubs = clubs),
      error: () => (this.error = 'Could not load clubs. Has the import run yet?'),
    });
  }

  loadStats(): void {
    this.loadingStats = true;
    this.api.getStats().subscribe({
      next: (stats) => {
        this.stats = stats;
        this.loadingStats = false;
      },
      error: () => (this.loadingStats = false),
    });
  }

  get outgoingPlayer(): Player | undefined {
    return this.players.find((p) => p.id === this.selectedPlayer);
  }

  get selectedClubName(): string {
    return this.clubs.find((c) => c.id === this.selectedClub)?.name ?? '';
  }

  get statTiles(): { icon: string; label: string; value: number }[] {
    const s = this.stats;
    return [
      { icon: '🧑‍🤝‍🧑', label: 'Players', value: s?.players ?? 0 },
      { icon: '🏟️', label: 'Clubs', value: s?.clubs ?? 0 },
      { icon: '🔗', label: 'Teammate links', value: s?.teammateLinks ?? 0 },
      { icon: '🧭', label: 'Positions in ontology', value: s?.positions ?? 0 },
    ];
  }

  get topScore(): number {
    return this.replacements.reduce((max, r) => Math.max(max, r.score), 1);
  }

  onClubChange(): void {
    this.selectedPlayer = '';
    this.replacements = [];
    this.hasSearched = false;
    if (!this.selectedClub) {
      this.players = [];
      return;
    }
    this.loadingPlayers = true;
    this.api.getClubPlayers(this.selectedClub).subscribe({
      next: (players) => {
        this.players = players;
        this.loadingPlayers = false;
      },
      error: () => {
        this.error = 'Could not load players for this club.';
        this.loadingPlayers = false;
      },
    });
  }

  findReplacements(): void {
    if (!this.selectedPlayer) return;
    this.loadingReplacements = true;
    this.hasSearched = true;
    this.error = '';
    this.api.getReplacements(this.selectedPlayer, this.budget).subscribe({
      next: (replacements) => {
        this.replacements = replacements;
        this.loadingReplacements = false;
      },
      error: () => {
        this.error = 'Could not fetch replacements.';
        this.loadingReplacements = false;
      },
    });
  }

  runImport(): void {
    this.importing = true;
    this.importMessage = '';
    this.error = '';
    this.api.runImport().subscribe({
      next: () => {
        this.importing = false;
        this.importMessage = 'Import triggered — refreshing stats shortly.';
        setTimeout(() => this.loadStats(), 4000);
      },
      error: () => {
        this.error = 'Import trigger failed.';
        this.importing = false;
      },
    });
  }

  initials(name: string): string {
    return name
      .split(' ')
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }

  positionGroup(position: string): string {
    return POSITION_GROUPS[position] ?? 'mid';
  }

  formatValue(v: number): string {
    if (!v) return '—';
    return `€${(v / 1_000_000).toFixed(1)}m`;
  }

  meterWidth(score: number): number {
    return Math.max(8, Math.round((score / this.topScore) * 100));
  }
}
