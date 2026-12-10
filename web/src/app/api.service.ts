import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface Club {
  id: string;
  name: string;
  league: string;
}

export interface Player {
  id: string;
  name: string;
  position: string;
  age: number;
  foot: string | null;
}

export interface TeammateLink {
  mate: string;
  at: string;
}

export interface Replacement {
  id: string;
  name: string;
  position: string;
  age: number;
  value: number;
  foot: string | null;
  links: TeammateLink[];
  exactPosition: boolean;
  coverFit: number;
  sameFoot: boolean;
  ageDiff: number;
  positionScore: number;
  chemistryScore: number;
  ageScore: number;
  footScore: number;
  score: number;
}

export interface Stats {
  players: number;
  clubs: number;
  teammateLinks: number;
  positions: number;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private http: HttpClient) {}

  getStats(): Observable<Stats> {
    return this.http.get<Stats>('/api/stats');
  }

  getClubs(): Observable<Club[]> {
    return this.http.get<Club[]>('/api/clubs');
  }

  getClubPlayers(clubId: string): Observable<Player[]> {
    return this.http.get<Player[]>(`/api/clubs/${clubId}/players`);
  }

  getReplacements(playerId: string, budget: number): Observable<Replacement[]> {
    return this.http.get<Replacement[]>('/api/replacements', {
      params: { id: playerId, budget },
    });
  }

  runImport(): Observable<unknown> {
    return this.http.post('/api/import', {});
  }
}
