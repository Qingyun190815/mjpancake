import { MahjongGame, type CreateGameInput, type GameReplay } from "../../../packages/core/src/index.js";

export class GameStore {
  private readonly games = new Map<string, MahjongGame>();

  create(input: CreateGameInput): MahjongGame {
    const game = new MahjongGame(input);
    this.games.set(game.id, game);
    return game;
  }

  get(id: string): MahjongGame | undefined {
    return this.games.get(id);
  }

  import(replay: GameReplay): MahjongGame {
    const game = MahjongGame.fromReplay(replay);
    this.games.set(game.id, game);
    return game;
  }
}
