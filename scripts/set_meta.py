"""Hand-maintained metadata for every TFT set (and mid-set) the importer builds.

`patch` is the last League client patch the set was live on; CommunityDragon keeps a
snapshot of the game files for every patch, so data and icons come from that set's
own final patch. `mutator` is the set's id inside CommunityDragon's tft/en_us.json.

Names, release months and mechanic blurbs are written by hand: double-check them
before relying on them for trivia answers.
"""

# Sets whose champions/traits come from the old `sets` dict instead of `setData`.
LEGACY = 'legacy'

SETS = [
    {
        'id': '1', 'set': 1, 'name': 'Beta', 'released': '2019-06', 'accent': '#8b6f47',
        'patch': '9.21', 'mutator': LEGACY, 'legacyKey': '1',
        'mechanic': {'name': 'Original ruleset', 'desc': 'The first set: the shared carousel, item combining and trait synergies, with no set-wide mechanic on top.'},
    },
    {
        'id': '2', 'set': 2, 'name': 'Rise of the Elements', 'released': '2019-11', 'accent': '#3fa7d6',
        'patch': '10.5', 'mutator': LEGACY, 'legacyKey': '2',
        'mechanic': {'name': 'Elemental Hexes', 'desc': 'Each game the board gets hexes of one element (Inferno, Ocean, Cloud or Mountain) that empower champions standing on them.'},
    },
    {
        'id': '3', 'set': 3, 'name': 'Galaxies', 'released': '2020-03', 'accent': '#7b5cff',
        'patch': '10.11', 'mutator': LEGACY, 'legacyKey': '3',
        'mechanic': {'name': 'Galaxies', 'desc': 'Every game takes place in a random galaxy that changes a rule for the whole lobby.'},
    },
    {
        'id': '3.5', 'set': 3, 'name': 'Galaxies: Return to the Stars', 'released': '2020-06', 'accent': '#7b5cff',
        'patch': '10.18', 'mutator': 'TFTSet3',
        'mechanic': {'name': 'Galaxies', 'desc': 'Every game takes place in a random galaxy that changes a rule for the whole lobby.'},
    },
    {
        'id': '4', 'set': 4, 'name': 'Fates', 'released': '2020-09', 'accent': '#e0475b',
        'patch': '11.1', 'mutator': 'TFTSet4',
        'mechanic': {'name': 'Chosen', 'desc': 'The shop sometimes offers a Chosen champion that counts as two of one of its traits and has bonus stats.'},
    },
    {
        'id': '4.5', 'set': 4, 'name': 'Fates: Festival of Beasts', 'released': '2021-01', 'accent': '#e0475b',
        'patch': '11.8', 'mutator': 'TFTSet4_Act2',
        'mechanic': {'name': 'Chosen', 'desc': 'The shop sometimes offers a Chosen champion that counts as two of one of its traits and has bonus stats.'},
    },
    {
        'id': '5', 'set': 5, 'name': 'Reckoning', 'released': '2021-04', 'accent': '#2fbf8f',
        'patch': '11.14', 'mutator': 'TFT_Set5',
        'mechanic': {'name': 'Shadow Items', 'desc': 'Shadow components build into stronger versions of normal items that come with a drawback.'},
    },
    {
        'id': '5.5', 'set': 5, 'name': 'Reckoning: Dawn of Heroes', 'released': '2021-07', 'accent': '#2fbf8f',
        'patch': '11.21', 'mutator': 'TFT_Set5_Stage2',
        'mechanic': {'name': 'Radiant Items', 'desc': 'Shadow items are replaced by Radiant items: blessed, much stronger versions of normal items.'},
    },
    {
        'id': '6', 'set': 6, 'name': 'Gizmos & Gadgets', 'released': '2021-11', 'accent': '#f2a93b',
        'patch': '12.2', 'mutator': 'TFT_Set6', 'itemListMutator': 'TFTSet6',
        'mechanic': {'name': 'Hextech Augments', 'desc': 'Three times a game you pick one of three augments that permanently change your game. Augments have been in every set since.'},
    },
    {
        'id': '6.5', 'set': 6, 'name': 'Gizmos & Gadgets: Neon Nights', 'released': '2022-02', 'accent': '#f2a93b',
        'patch': '12.10', 'mutator': 'TFTSet6_Stage2', 'itemListMutator': 'TFTSet6_Stage2',
        'mechanic': {'name': 'Hextech Augments', 'desc': 'Three times a game you pick one of three augments that permanently change your game.'},
    },
    {
        'id': '7', 'set': 7, 'name': 'Dragonlands', 'released': '2022-06', 'accent': '#e26d2c',
        'patch': '12.16', 'mutator': 'TFTSet7', 'itemListMutator': 'TFTSet7',
        'mechanic': {'name': 'Dragons', 'desc': 'Dragon units take up two team slots but count as three of their trait.'},
    },
    {
        'id': '7.5', 'set': 7, 'name': 'Dragonlands: Uncharted Realms', 'released': '2022-09', 'accent': '#e26d2c',
        'patch': '12.22', 'mutator': 'TFTSet7_Stage2', 'itemListMutator': 'TFTSet7_Stage2',
        'mechanic': {'name': 'Dragons', 'desc': 'Dragon units take up two team slots but count as three of their trait.'},
    },
    {
        'id': '8', 'set': 8, 'name': 'Monsters Attack!', 'released': '2022-12', 'accent': '#e84393',
        'patch': '13.5', 'mutator': 'TFTSet8', 'itemListMutator': 'TFTSet8',
        'mechanic': {'name': 'Hero Augments', 'desc': 'Augments that change one specific champion\'s ability or role.'},
    },
    {
        'id': '8.5', 'set': 8, 'name': 'Monsters Attack!: Glitched Out!!', 'released': '2023-03', 'accent': '#e84393',
        'patch': '13.11', 'mutator': 'TFTSet8_Stage2', 'itemListMutator': 'TFTSet8_Stage2',
        'mechanic': {'name': 'Hero Augments', 'desc': 'Augments that change one specific champion\'s ability or role.'},
    },
    {
        'id': '9', 'set': 9, 'name': 'Runeterra Reforged', 'released': '2023-06', 'accent': '#c8aa6e',
        'patch': '13.17', 'mutator': 'TFTSet9',
        'mechanic': {'name': 'Regions & Portals', 'desc': 'Traits are built around Runeterra\'s regions, and the lobby votes on a region portal that changes the game.'},
    },
    {
        'id': '9.5', 'set': 9, 'name': 'Runeterra Reforged: Horizonbound', 'released': '2023-09', 'accent': '#c8aa6e',
        'patch': '13.22', 'mutator': 'TFTSet9_Stage2',
        'mechanic': {'name': 'Regions & Portals', 'desc': 'Traits are built around Runeterra\'s regions, and the lobby votes on a region portal that changes the game.'},
    },
    {
        'id': '10', 'set': 10, 'name': 'Remix Rumble', 'released': '2023-11', 'accent': '#ff5fa2',
        'patch': '14.5', 'mutator': 'TFTSet10',
        'mechanic': {'name': 'Headliners', 'desc': 'The shop offers Headliner champions that grant an extra trait point and bonus power.'},
    },
    {
        'id': '11', 'set': 11, 'name': 'Inkborn Fables', 'released': '2024-03', 'accent': '#d94f3d',
        'patch': '14.14', 'mutator': 'TFTSet11',
        # A real trait, but its champions are picked at random each game, so the data lists none.
        'extraTraits': ['Exalted'],
        'mechanic': {'name': 'Encounters', 'desc': 'A champion may appear at the start of the game with an Encounter that changes the rules for that game.'},
    },
    {
        'id': '12', 'set': 12, 'name': "Magic n' Mayhem", 'released': '2024-07', 'accent': '#a66bff',
        'patch': '14.22', 'mutator': 'TFTSet12',
        'mechanic': {'name': 'Charms', 'desc': 'One-time magical effects that can show up in the shop for a gold cost.'},
    },
    {
        'id': '13', 'set': 13, 'name': 'Into the Arcane', 'released': '2024-11', 'accent': '#4fd1c5',
        'patch': '15.6', 'mutator': 'TFTSet13',
        'mechanic': {'name': 'Anomalies', 'desc': 'Late in the game you can roll for an Anomaly that gives one of your units a unique upgrade.'},
    },
    {
        'id': '14', 'set': 14, 'name': 'Cyber City', 'released': '2025-04', 'accent': '#00c2ff',
        'patch': '15.14', 'mutator': 'TFTSet14',
        'mechanic': {'name': 'Hacks', 'desc': 'Hacks alter normal parts of the game, such as the shop, the carousel or loot.'},
    },
    {
        'id': '15', 'set': 15, 'name': 'K.O. Coliseum', 'released': '2025-07', 'accent': '#ff7a1a',
        'patch': '15.23', 'mutator': 'TFTSet15',
        'mechanic': {'name': 'Power Ups', 'desc': 'Power Ups give individual champions extra abilities or bonuses.'},
    },
    {
        'id': '16', 'set': 16, 'name': 'Lore & Legends', 'released': '2025-12', 'accent': '#6b8cff',
        'patch': '16.7', 'mutator': 'TFTSet16',
        'mechanic': {'name': 'Unlockable Champions', 'desc': 'Some champions must be unlocked during the game before they can show up in your shop.'},
    },
    {
        'id': '17', 'set': 17, 'name': 'Space Gods', 'released': '2026-04', 'accent': '#9b7bff',
        'patch': '16.15', 'mutator': 'TFTSet17',
        'mechanic': {'name': 'Realm of the Gods', 'desc': 'Gods offer divine offerings and boons over the course of the game.'},
    },
    {
        'id': '18', 'set': 18, 'name': 'Enchanted Wilds', 'released': '2026-08', 'accent': '#3fbf6f',
        'patch': '16.24', 'mutator': 'TFTSet18',
        'mechanic': {'name': 'Wisps', 'desc': 'Single-use shop denizens that grant boons when bought.'},
    },
    {
        # `live`: always built from the newest patch. Not in CommunityDragon yet (TFT moved to its
        # own Unreal Engine client in Set 18), so it uses Data Dragon, which has only names, costs
        # and pictures; it switches to CommunityDragon's full data by itself once that's there.
        # When the next set launches, give this one its final `patch` and move `live` to the new set.
        'id': '19', 'set': 19, 'name': 'Prismatic Tour', 'released': '2026-12', 'accent': '#ff4fd8',
        'live': True, 'mutator': 'TFTSet19',
        'mechanic': None,
    },
]
