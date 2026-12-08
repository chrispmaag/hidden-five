# Hidden Five — Rules

Hidden Five is a deduction game for 2 to 4 players. Each player has five numbered tiles on a stand. **You can see everyone else's numbers but never your own.** On your turn you reveal a new tile and then use a face-up tile to ask a clue about your own stand. The first player to name all five of their own numbers wins. Each player gets only one guess, and a wrong guess knocks you out.

This document is the single source of truth for the rules. Every rule has a stable ID (`R-xx`). Code comments, tests (`tests/rules/*.test.ts`, where every test name starts with its rule ID) and bug reports refer to these IDs. Never renumber a rule. If a rule is retired, mark it *withdrawn* and keep its number. Rules R-37 to R-43 were added when the game grew from 2 to 2–4 players.

Below, **N** is the number of players (2, 3 or 4). Sections marked **Engine** are aimed at implementers. Everything else is written for players.

---

## 1. Components

**R-01 Tiles.** There are 60 tiles, numbered 1 to 60. Every number appears exactly once.

**R-02 Colors.** Each tile has one of five colors, indexed 0 to 4 (green, purple, blue, red, yellow). A tile's color is `(n − 1) mod 5`, so 1 is green, 2 is purple, …, 5 is yellow, 6 is green again, and so on. Each color has 12 tiles.

**R-03 Dots.** Each tile shows 1, 2 or 3 dots. For tile `n`, with `k = floor((n − 1) / 5)`:

  `dots = (k mod 3) + 1`   (equivalently `((n − 1) // 5) % 3 + 1`)

This is our own dot table. Tiles 1–5 have 1 dot, 6–10 have 2, 11–15 have 3, 16–20 have 1 again, and so on. All five tiles in the same group of five share a dot count. It gives exactly 20 tiles each with 1, 2 and 3 dots, and within every color there are 4 tiles of each dot count. The engine exposes this as `tileInfo(n)` and `ALL_TILES`.

**R-04 Stand and sorting zone.** Each player has a stand with 5 slots, numbered 0 to 4. Slot 0 always holds the smallest of that player's numbers and slot 4 the largest. In front of the stand is a sorting zone with 6 *notches*, numbered 0 to 5. Notch 0 is below slot 0, notch `i` sits between slots `i − 1` and `i`, and notch 5 is above slot 4.

## 2. Setup

**R-37 Players and seats.** A game has 2 to 4 players (`MIN_PLAYERS`..`MAX_PLAYERS`), seated 0 to N − 1 in turn (clockwise) order. Solo play is always 1 human against 1 computer opponent, a 2-player game. Online tables seat 2 to 4 people. **Engine:** `createGame` throws if `names` has fewer than 2 or more than 4 entries.

**R-05 Deal.** All 60 tiles are shuffled face down. Each player gets exactly **one random tile of each color**, so 5 tiles with 5 different colors.

**R-06 Stand order.** A player's 5 tiles go on their stand in strictly ascending order, from slot 0 (smallest) to slot 4 (largest). The colors on a stand therefore come in whatever order the numbers dictate. Players can see the colors of their own slots but not the numbers.

**R-07 Pool.** Next, one random tile of each color is placed face up in the middle of the table, whatever the number of players. These 5 tiles start the **pool**, the face-up tiles available for clues.

**R-08 Supply.** The remaining `60 − 5N − 5` tiles stay face down as the **supply**. That is 45, 40 or 35 tiles for 2, 3 or 4 players, with `11 − N` tiles of each color (9, 8 or 7). At every moment, every tile is in exactly one of these places: a stand, the pool, the supply, or a player's clue area.

**R-09 Starting state.** The starting player is either chosen by the host or picked at random from the seed, from any seat 0 to N − 1. The game opens in the **reveal** phase of turn 1. No one has guessed, no clues have been asked, and there is no winner yet.

## 3. Turn and Reveal

**R-10 Taking turns.** Only the current player may reveal or ask a clue. If anyone else tries, the action is rejected with `NOT_YOUR_TURN`. Guesses are the exception (R-20).

**R-11 Turn order.** A normal turn has two steps, always in this order:
  1. **Reveal** a tile (phase `reveal`).
  2. **Ask a clue**, either SORT or COMPARE (phase `clue`).

A reveal outside the `reveal` phase is rejected with `WRONG_PHASE`, and so is a clue outside the `clue` phase.

**R-12 Reveal.** The current player picks a color. A random face-down tile of that color moves from the supply into the pool, where everyone can see it. The tile is logged as `{type:'reveal', player, turn, tile}`. The player picks the color, not the tile, and the engine's seeded RNG chooses which tile of that color is drawn. The phase becomes `clue`, and it is still the same player's turn. While the supply lasts and nobody has been knocked out mid-turn, the pool holds 5 tiles at the start of a turn and 6 during the clue step. R-40 explains how it can grow beyond that.

**R-13 Empty color.** You can only reveal a color that still has face-down tiles. If you choose a color that has run out, the action is rejected with `COLOR_EMPTY`. Pick another color. **Engine:** a color value outside 0–4 is treated the same way. (If the whole supply is empty, the reveal step is skipped; see R-30.)

**R-14 Passing the turn.** After the clue is answered, the turn passes to the **next player still in the game** (R-38), and the turn counter goes up by 1. The new turn starts in:
  - `reveal` if the supply still has tiles;
  - `clue` if the supply is empty but the pool is not, and a `skipReveal` entry is logged (R-30);
  - `mustGuess` if both the supply and the pool are empty (R-31).

**R-38 Seat order with skips.** "Next player" always means the next seat clockwise: seat + 1, then seat + 2, and so on, wrapping from N − 1 back to 0 and skipping eliminated players. With two players this simply alternates.

## 4. Clues

**R-15 Choosing the clue tile.** A clue always uses one tile from the pool. If the named tile isn't in the pool, the action is rejected with `TILE_NOT_IN_POOL`.

**R-16 Clue tiles are kept.** The clue tile leaves the pool for good. It is placed in the **asker's clue area** together with the answer, and it stays there, visible to all players, until the game ends, even if the asker is later eliminated. The clue area keeps the order in which clues were asked. Asking a clue never changes anyone else's clue area.

### 4a. SORT

**R-17 Sort.** You ask where the chosen tile would fit among your own five numbers. The answer is the notch (R-04), which equals **the number of your stand numbers smaller than the tile**, from 0 to 5. Notch 0 means the tile is smaller than all your numbers. Notch 5 means it is larger than all of them. Since all numbers are unique, ties never happen. The clue is recorded as `{kind:'sort', tile, notch}` and logged as `{type:'sort', player, turn, tile, notch}`.

### 4b. COMPARE

**R-18 Compare.** You hold the chosen tile next to one of your own slots `i` and ask: "Do these two tiles have the same number of dots?" The answer is yes or no. The colors don't need to match. The clue is recorded as `{kind:'compare', tile, slot, same}` and logged as `{type:'compare', player, turn, tile, slot, same}`.

**R-19 Valid slot.** The slot must be a whole number from 0 to 4. If it isn't, the action is rejected with `BAD_SLOT`.

## 5. Guess and end of game

**R-20 Guess any time.** Any player who is still in the game may guess at any moment while the game is running, including during someone else's turn, between their own reveal and clue, and in the `mustGuess` phase. Guessing is never rejected with `NOT_YOUR_TURN` or `WRONG_PHASE`.

**R-21 Guess format.** A guess is exactly 5 whole numbers, each from 1 to 60, in strictly ascending order (your slot 0 through slot 4). A guess in any other form is rejected with `BAD_GUESS_FORMAT`. In that case **nothing happens**: the guess isn't used up, nothing is logged, and you can try again.

**R-22 One guess each.** Each player can guess only once. A second guess is rejected with `ALREADY_GUESSED`. With 3 or 4 players this happens whenever an eliminated player tries again while the game continues. With 2 players every valid guess ends the game, so `GAME_OVER` comes first.

**R-23 Correct guess.** If all 5 numbers match your stand, slot by slot, you **win immediately**, however many players are left. The game moves to phase `over` with `winner` set to you. The log records `{type:'guess', …, correct:true}` and then `{type:'end', winner}`.

**R-24 Wrong guess.** If even one number is wrong, you are **eliminated** (`guessed = true`, `eliminated = true`) and `{type:'guess', …, correct:false}` is logged. What happens next is set by R-39 and R-40. With two players, your opponent **wins immediately**, whether or not they have guessed.

**R-39 Last player standing.** After a wrong guess, if exactly one player is still in the game, that player wins immediately, even if they have never guessed. `{type:'end', winner}` is logged and the phase becomes `over`. If two or more players are still in, **the game continues** without the eliminated player. `winner` is never `null` in our rules. The value is reserved for future variants.

**R-40 Eliminated during your own turn.** If the current player is eliminated and the game continues, their turn ends at once. The turn passes to the next player still in (R-38) and the turn counter goes up by 1. The new turn's phase is worked out fresh, exactly as in R-14. A tile they revealed earlier in that turn stays in the pool, so the pool can then hold more than 6 tiles. If someone else is eliminated, the current player's turn and phase are unchanged.

**R-41 Watching from the sidelines.** An eliminated player takes no more turns (R-38) and cannot guess again (`ALREADY_GUESSED`, R-22). Their stand and clue tiles stay on the table and remain visible to everyone for the rest of the game.

**R-25 Game over.** Once the phase is `over`, every action from every player is rejected with `GAME_OVER`.

## 6. Visibility (fair play)

**R-26 What you can see.** At any moment, your view (`projectView(state, you)`) shows:
  - the number of players (`playerCount`);
  - the 5 stand numbers of **every other player**, including eliminated ones (`opponents`, ordered by seat);
  - the pool;
  - every clue area, yours and everyone else's, with tiles and answers;
  - the full log;
  - the number of face-down tiles left in each color, and the total;
  - the **colors** of your own 5 slots;
  - the current player, phase, turn, winner, and who has guessed or been eliminated.

**R-27 What you can never see.** While the game is running, your view must not contain your own stand numbers, the numbers of the supply tiles, or the order of the supply. This applies after you are eliminated too. **Engine:** take two game states that differ only in your hidden numbers (same colors in the same slots) and in the identity or order of the supply (same count per color). They must produce exactly the same view for you. The RNG state and seed are not part of a view.

**R-28 Final reveal.** When the game ends, the view also includes `finalStands`, which lists every player's stand indexed by player id. Before that, `finalStands` must be absent.

**R-29 AI plays fair.** A computer opponent decides only from its own `PlayerView`, through `decideAI(view, level, rand)`. It never receives the game state and must not modify the view it is given. Every intent it returns must be legal when applied for its seat. On its own turn, while the game is running, it must return an action. Off-turn it may only return `null` or a guess. When the game is over it returns `null`. (AI seats are only used in 2-player solo games, R-37.)

## 7. Edge cases and engine guarantees

**R-30 Supply runs out.** When the supply is empty, the reveal step is skipped. Each such turn starts directly in phase `clue`, and `{type:'skipReveal', player, turn}` is logged for that turn. This also applies to a turn that starts because of R-40. The pool then shrinks by one tile per turn.

**R-31 Everything runs out.** When both the supply and the pool are empty, the turn passes into phase `mustGuess`. In this phase the only legal action is a guess. Reveals and clues are rejected with `WRONG_PHASE`. Any player still in the game may also guess (R-20).

**R-42 The forced-guess chain.** If the current player guesses wrong in `mustGuess`, R-40 passes the forced guess to the next player still in, and the phase stays `mustGuess`. This repeats until someone guesses right (R-23) or only one player is left (R-39), so the game always ends.

**R-32 Length of a full game.** Let `S = 60 − 5N − 5` be the starting supply. If nobody guesses before the end, the game has exactly `S` turns with a reveal, then 5 clue-only turns (each logging `skipReveal`), and reaches `mustGuess` on turn `S + 6`. In total there are `S` reveals and `S + 5` clues.

| N | S | reveals | clues | `mustGuess` on turn |
|---|---|---|---|---|
| 2 | 45 | 45 | 50 | 51 |
| 3 | 40 | 40 | 45 | 46 |
| 4 | 35 | 35 | 40 | 41 |

**R-33 Unknown player.** An action whose `player` is not a seat in this game (an integer from 0 to N − 1) is rejected with `UNKNOWN_PLAYER`.

**R-34 Error precedence.** When an action breaks more than one rule, the first matching error in this list is reported:
  1. `GAME_OVER` (a finished game accepts nothing, from anyone)
  2. `UNKNOWN_PLAYER`
  3. For guesses: `ALREADY_GUESSED`, then `BAD_GUESS_FORMAT`
  4. For reveal and clues: `NOT_YOUR_TURN`, then `WRONG_PHASE`, then argument errors (`COLOR_EMPTY`; for clues `TILE_NOT_IN_POOL`, then `BAD_SLOT`).

  An eliminated player is never the current player, so their reveals and clues get `NOT_YOUR_TURN`. **Engine:** untyped input from the network with an unknown action `type` is rejected with `WRONG_PHASE`.

**R-35 Purity.** `applyAction(state, action)` never mutates `state`, and that includes nested arrays and objects. On success it returns `{ok:true, state: newState}`. On failure it returns `{ok:false, code, error}` with a readable message, and the game carries on unchanged.

**R-36 Determinism.** `createGame` with the same options always produces the same game. Applying the same actions to the same state always produces the same result, including which tile each reveal draws.

**R-43 Who answers clues.** In the source game, a neighbor of the asker answers each clue. Here the engine answers automatically and always correctly, so who sits next to whom has no effect on the answers.

---

## Differences from the source mechanics

Hidden Five borrows its core mechanics (hidden ascending stands, reveal-then-clue turns, sort and compare clues, one guess per player) from an existing tabletop deduction game. The rules text, dot table, names and presentation here are our own. Our changes:

- **2 to 4 players, like the source.** Solo play is fixed at 1 human against 1 AI (R-37).
- **Clues are answered automatically.** In the source, a neighbor (left or right of the asker) places the sort tile or answers "yes/no". Here the engine answers, so answers are always correct and immediate, and the choice of neighbor doesn't matter (R-43).
- **Our own dot table** (R-03) replaces the printed one. It is balanced: 20 tiles of each dot count, and 4 of each per color.
- **Notebook.** The source provides paper boards and markers. Note-taking and deduction aids are a UI concern and not part of these rules.
- **Starting player.** The source says the youngest player starts. We pick the starting player from the seed or let the host choose (R-09).
- **Supply exhaustion** is not covered by the source. Our rulings: R-13 (`COLOR_EMPTY`), R-30 (skip the reveal), R-31 (forced `mustGuess`) and R-42 (the forced-guess chain).
- **Elimination mid-turn** is not covered by the source. Our ruling is R-40.

## Ambiguities in the source and how we resolve them

| # | Source situation | Our ruling |
|---|---|---|
| A1 | The source says there are "always 6 tiles to choose from" for a clue. That stops being true once the supply runs out, or after an elimination mid-turn. | The pool holds 6 tiles during the clue step only while the supply lasts and nobody has been knocked out mid-turn. Afterwards it can shrink (R-30) or grow (R-40). |
| A2 | The source doesn't say what happens when the chosen color has no face-down tiles left. | The reveal is rejected with `COLOR_EMPTY` and the player picks another color (R-13). |
| A3 | The source doesn't say what happens when the whole supply is empty. | The reveal step is skipped and `skipReveal` is logged (R-30). |
| A4 | The source doesn't say what happens when the pool is empty and no clue can be asked. | The game enters `mustGuess`, where only guesses are allowed (R-31), passed along the table on each wrong guess (R-42). |
| A5 | The source says the last player who "has not yet made a guess" wins. It is unclear whether that player must still guess correctly. | No. They win automatically as soon as everyone else is eliminated (R-39). |
| A6 | The source doesn't say whether you can guess between your reveal and your clue, or during the forced end. | Yes, a guess is allowed at any moment before the game ends (R-20, R-31). |
| A7 | Malformed guesses (wrong count, unsorted) can't happen at a table. | Such guesses are rejected and the guess is not used up (R-21). |
| A8 | The source says you choose "a color", not a specific tile, to reveal. | The player picks the color and the seeded RNG picks the tile (R-12, R-36). |
| A9 | The source gives no outcome for a game where nobody can guess correctly. | It can't stall. `mustGuess` forces guesses until someone is right or one player is left (R-42), so `winner: null` never occurs. |
| A10 | The source doesn't say what happens to the rest of your turn if you guess wrong on your own turn. | Your turn ends at once and the next player starts a fresh turn. Any tile you revealed stays in the pool (R-40). |
| A11 | The source says eliminated players "watch from the sidelines" but doesn't say whether their tiles stay out. | Their stand and clue tiles stay visible to everyone (R-41), and still count as information for the other players. |
