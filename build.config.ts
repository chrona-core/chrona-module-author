export const buildConfig = {
  "steps": [
    {
      "type": "bun",
      "target": "linux-x64",
      "toolchain": "1.4.5",
      "entry": "index.ts",
      "inputs": [
        "bun.lock",
        "contracts.ts",
        "distribution.ts",
        "files.ts",
        "git-import.ts",
        "index.ts",
        "material.ts",
        "observation.ts",
        "package.json",
        "plan.ts",
        "publish.ts",
        "template.ts",
        "validate.ts",
        "workflow.ts",
        "workspace-sdk.ts"
      ],
      "outputs": ["index.ts"]
    },
    {
      "type": "bun",
      "target": "linux-x64",
      "toolchain": "1.4.5",
      "entry": "test.ts",
      "inputs": [
        "bun.lock",
        "contracts.ts",
        "distribution.ts",
        "files.ts",
        "git-import.ts",
        "material.ts",
        "observation.ts",
        "package.json",
        "plan.ts",
        "publish.ts",
        "template.ts",
        "test.ts",
        "validate.ts",
        "workflow.ts",
        "workspace-sdk.ts"
      ],
      "outputs": ["test.ts"]
    }
  ],
  "assets": [
    {
      "path": "LICENSE",
      "sha256": "ec698798d97e2fdf85077e23eca23ec4ab31f3c205d7d84ffb8b686a4b4069e7"
    },
    {
      "path": "templates/page/.gitignore",
      "sha256": "a2c5c96b8bf31a0b4c6d4e64b094c3eb4ca45fbfdfbd71fd4a9e10b26b14e00c"
    },
    {
      "path": "templates/page/AGENTS.md",
      "sha256": "85ae9fd598101c88908746ad837e4eaeed93f0e749bc961a630bb51b9e348fc6"
    },
    {
      "path": "templates/page/README.md",
      "sha256": "a3c1a45c4bfd01f7c3936f97f91ee47a51eff45bf00d56d1ba1f00556c3aa852"
    },
    {
      "path": "templates/page/bun.lock",
      "sha256": "3e83b04f2f374bbb4f97f9aabec2cb6e2d40356265d7142fabc13ac34e128dcf"
    },
    {
      "path": "templates/page/index.ts",
      "sha256": "83878861f59b1fc3291d53272fe3a5464d007b0a89a8a691faff810724d8b29c"
    },
    {
      "path": "templates/page/package.json",
      "sha256": "658fff05ac257c1de424f91111527aa18bebd7eebb8b3ff2713dd7ca465ffe9c"
    },
    {
      "path": "templates/page/preview.ts",
      "sha256": "b6a3f3ad80e5ffffb6ebb6f54d16400a053d28e2df1eee6a662e72f8275bdd0a"
    },
    {
      "path": "templates/page/src/App.tsx",
      "sha256": "6d331521b396bdaf87fb24eadb76ea337b4f456fd2fe27f69e02dff864f75e36"
    },
    {
      "path": "templates/page/src/Workspace.tsx",
      "sha256": "d259b8618e08122bd0714240906f0de3039537f69e5071716b46a8093a35d936"
    },
    {
      "path": "templates/page/src/checklist.ts",
      "sha256": "ae7c68112f37ed6e50f109b2991d35672a0eb2c460db9dd4b41e7ce94dd5923e"
    },
    {
      "path": "templates/page/src/pages.ts",
      "sha256": "b45f9b5da611d4f24543bdd719bec03fe759ad55512853502d4faed0eeb3ede6"
    },
    {
      "path": "templates/page/test.ts",
      "sha256": "b6b62dd0eccbaba15598f2b9dd7728c827badc7a364b61f5de0f12cc93361a8a"
    },
    {
      "path": "templates/page/storage.config.ts",
      "sha256": "587aeff0545a6d2202abc6024bea1200ffd70bd20bc6faf94b5cb0b2d41cf5c9"
    },
    {
      "path": "lib.esnext.d.ts",
      "npm": "typescript/lib/lib.esnext.d.ts",
      "sha256": "2ab096661c711e4a81cc464fa1e6feb929a54f5340b46b0a07ac6bbf857471f0"
    },
    {
      "path": "lib.es2024.d.ts",
      "npm": "typescript/lib/lib.es2024.d.ts",
      "sha256": "8fd575e12870e9944c7e1d62e1f5a73fcf23dd8d3a321f2a2c74c20d022283fe"
    },
    {
      "path": "lib.es2023.d.ts",
      "npm": "typescript/lib/lib.es2023.d.ts",
      "sha256": "27bdc30a0e32783366a5abeda841bc22757c1797de8681bbe81fbc735eeb1c10"
    },
    {
      "path": "lib.es2022.d.ts",
      "npm": "typescript/lib/lib.es2022.d.ts",
      "sha256": "ee7bad0c15b58988daa84371e0b89d313b762ab83cb5b31b8a2d1162e8eb41c2"
    },
    {
      "path": "lib.es2021.d.ts",
      "npm": "typescript/lib/lib.es2021.d.ts",
      "sha256": "feecb1be483ed332fad555aff858affd90a48ab19ba7272ee084704eb7167569"
    },
    {
      "path": "lib.es2020.d.ts",
      "npm": "typescript/lib/lib.es2020.d.ts",
      "sha256": "5efce4fc3c29ea84e8928f97adec086e3dc876365e0982cc8479a07954a3efd4"
    },
    {
      "path": "lib.es2019.d.ts",
      "npm": "typescript/lib/lib.es2019.d.ts",
      "sha256": "68d73b4a11549f9c0b7d352d10e91e5dca8faa3322bfb77b661839c42b1ddec7"
    },
    {
      "path": "lib.es2018.d.ts",
      "npm": "typescript/lib/lib.es2018.d.ts",
      "sha256": "5e1c4c362065a6b95ff952c0eab010f04dcd2c3494e813b493ecfd4fcb9fc0d8"
    },
    {
      "path": "lib.es2017.d.ts",
      "npm": "typescript/lib/lib.es2017.d.ts",
      "sha256": "e44bb8bbac7f10ecc786703fe0a6a4b952189f908707980ba8f3c8975a760962"
    },
    {
      "path": "lib.es2016.d.ts",
      "npm": "typescript/lib/lib.es2016.d.ts",
      "sha256": "3facaf05f0c5fc569c5649dd359892c98a85557e3e0c847964caeb67076f4d75"
    },
    {
      "path": "lib.es2015.d.ts",
      "npm": "typescript/lib/lib.es2015.d.ts",
      "sha256": "45b7ab580deca34ae9729e97c13cfd999df04416a79116c3bfb483804f85ded4"
    },
    {
      "path": "lib.es5.d.ts",
      "npm": "typescript/lib/lib.es5.d.ts",
      "sha256": "c430d44666289dae81f30fa7b2edebf186ecc91a2d4c71266ea6ae76388792e1"
    },
    {
      "path": "lib.decorators.d.ts",
      "npm": "typescript/lib/lib.decorators.d.ts",
      "sha256": "8e7f8264d0fb4c5339605a15daadb037bf238c10b654bb3eee14208f860a32ea"
    },
    {
      "path": "lib.decorators.legacy.d.ts",
      "npm": "typescript/lib/lib.decorators.legacy.d.ts",
      "sha256": "782dec38049b92d4e85c1585fbea5474a219c6984a35b004963b00beb1aab538"
    },
    {
      "path": "lib.es2015.core.d.ts",
      "npm": "typescript/lib/lib.es2015.core.d.ts",
      "sha256": "c57796738e7f83dbc4b8e65132f11a377649c00dd3eee333f672b8f0a6bea671"
    },
    {
      "path": "lib.es2015.collection.d.ts",
      "npm": "typescript/lib/lib.es2015.collection.d.ts",
      "sha256": "dc2df20b1bcdc8c2d34af4926e2c3ab15ffe1160a63e58b7e09833f616efff44"
    },
    {
      "path": "lib.es2015.iterable.d.ts",
      "npm": "typescript/lib/lib.es2015.iterable.d.ts",
      "sha256": "0559b1f683ac7505ae451f9a96ce4c3c92bdc71411651ca6ddb0e88baaaad6a3"
    },
    {
      "path": "lib.es2015.symbol.d.ts",
      "npm": "typescript/lib/lib.es2015.symbol.d.ts",
      "sha256": "4ff2a353abf8a80ee399af572debb8faab2d33ad38c4b4474cff7f26e7653b8d"
    },
    {
      "path": "lib.es2015.generator.d.ts",
      "npm": "typescript/lib/lib.es2015.generator.d.ts",
      "sha256": "515d0b7b9bea2e31ea4ec968e9edd2c39d3eebf4a2d5cbd04e88639819ae3b71"
    },
    {
      "path": "lib.es2015.promise.d.ts",
      "npm": "typescript/lib/lib.es2015.promise.d.ts",
      "sha256": "0dc1e7ceda9b8b9b455c3a2d67b0412feab00bd2f66656cd8850e8831b08b537"
    },
    {
      "path": "lib.es2015.proxy.d.ts",
      "npm": "typescript/lib/lib.es2015.proxy.d.ts",
      "sha256": "ce691fb9e5c64efb9547083e4a34091bcbe5bdb41027e310ebba8f7d96a98671"
    },
    {
      "path": "lib.es2015.reflect.d.ts",
      "npm": "typescript/lib/lib.es2015.reflect.d.ts",
      "sha256": "8d697a2a929a5fcb38b7a65594020fcef05ec1630804a33748829c5ff53640d0"
    },
    {
      "path": "lib.es2015.symbol.wellknown.d.ts",
      "npm": "typescript/lib/lib.es2015.symbol.wellknown.d.ts",
      "sha256": "fb0f136d372979348d59b3f5020b4cdb81b5504192b1cacff5d1fbba29378aa1"
    },
    {
      "path": "lib.es2016.array.include.d.ts",
      "npm": "typescript/lib/lib.es2016.array.include.d.ts",
      "sha256": "d15bea3d62cbbdb9797079416b8ac375ae99162a7fba5de2c6c505446486ac0a"
    },
    {
      "path": "lib.es2016.intl.d.ts",
      "npm": "typescript/lib/lib.es2016.intl.d.ts",
      "sha256": "68d18b664c9d32a7336a70235958b8997ebc1c3b8505f4f1ae2b7e7753b87618"
    },
    {
      "path": "lib.es2017.arraybuffer.d.ts",
      "npm": "typescript/lib/lib.es2017.arraybuffer.d.ts",
      "sha256": "eb3d66c8327153d8fa7dd03f9c58d351107fe824c79e9b56b462935176cdf12a"
    },
    {
      "path": "lib.es2017.date.d.ts",
      "npm": "typescript/lib/lib.es2017.date.d.ts",
      "sha256": "38f0219c9e23c915ef9790ab1d680440d95419ad264816fa15009a8851e79119"
    },
    {
      "path": "lib.es2017.intl.d.ts",
      "npm": "typescript/lib/lib.es2017.intl.d.ts",
      "sha256": "4de680d5bb41c17f7f68e0419412ca23c98d5749dcaaea1896172f06435891fc"
    },
    {
      "path": "lib.es2017.object.d.ts",
      "npm": "typescript/lib/lib.es2017.object.d.ts",
      "sha256": "69ab18c3b76cd9b1be3d188eaf8bba06112ebbe2f47f6c322b5105a6fbc45a2e"
    },
    {
      "path": "lib.es2017.sharedmemory.d.ts",
      "npm": "typescript/lib/lib.es2017.sharedmemory.d.ts",
      "sha256": "a680117f487a4d2f30ea46f1b4b7f58bef1480456e18ba53ee85c2746eeca012"
    },
    {
      "path": "lib.es2017.string.d.ts",
      "npm": "typescript/lib/lib.es2017.string.d.ts",
      "sha256": "2f11ff796926e0832f9ae148008138ad583bd181899ab7dd768a2666700b1893"
    },
    {
      "path": "lib.es2017.typedarrays.d.ts",
      "npm": "typescript/lib/lib.es2017.typedarrays.d.ts",
      "sha256": "954296b30da6d508a104a3a0b5d96b76495c709785c1d11610908e63481ee667"
    },
    {
      "path": "lib.es2018.asynciterable.d.ts",
      "npm": "typescript/lib/lib.es2018.asynciterable.d.ts",
      "sha256": "0a969edff4bd52585473d24995c5ef223f6652d6ef46193309b3921d65dd4376"
    },
    {
      "path": "lib.es2018.asyncgenerator.d.ts",
      "npm": "typescript/lib/lib.es2018.asyncgenerator.d.ts",
      "sha256": "ac9538681b19688c8eae65811b329d3744af679e0bdfa5d842d0e32524c73e1c"
    },
    {
      "path": "lib.es2018.promise.d.ts",
      "npm": "typescript/lib/lib.es2018.promise.d.ts",
      "sha256": "811ec78f7fefcabbda4bfa93b3eb67d9ae166ef95f9bff989d964061cbf81a0c"
    },
    {
      "path": "lib.es2018.regexp.d.ts",
      "npm": "typescript/lib/lib.es2018.regexp.d.ts",
      "sha256": "717937616a17072082152a2ef351cb51f98802fb4b2fdabd32399843875974ca"
    },
    {
      "path": "lib.es2018.intl.d.ts",
      "npm": "typescript/lib/lib.es2018.intl.d.ts",
      "sha256": "9e9fbd7030c440b33d021da145d3232984c8bb7916f277e8ffd3dc2e3eae2bdb"
    },
    {
      "path": "lib.es2019.array.d.ts",
      "npm": "typescript/lib/lib.es2019.array.d.ts",
      "sha256": "d7e7d9b7b50e5f22c915b525acc5a49a7a6584cf8f62d0569e557c5cfc4b2ac2"
    },
    {
      "path": "lib.es2019.object.d.ts",
      "npm": "typescript/lib/lib.es2019.object.d.ts",
      "sha256": "71c37f4c9543f31dfced6c7840e068c5a5aacb7b89111a4364b1d5276b852557"
    },
    {
      "path": "lib.es2019.string.d.ts",
      "npm": "typescript/lib/lib.es2019.string.d.ts",
      "sha256": "576711e016cf4f1804676043e6a0a5414252560eb57de9faceee34d79798c850"
    },
    {
      "path": "lib.es2019.symbol.d.ts",
      "npm": "typescript/lib/lib.es2019.symbol.d.ts",
      "sha256": "89c1b1281ba7b8a96efc676b11b264de7a8374c5ea1e6617f11880a13fc56dc6"
    },
    {
      "path": "lib.es2019.intl.d.ts",
      "npm": "typescript/lib/lib.es2019.intl.d.ts",
      "sha256": "74f7fa2d027d5b33eb0471c8e82a6c87216223181ec31247c357a3e8e2fddc5b"
    },
    {
      "path": "lib.es2020.bigint.d.ts",
      "npm": "typescript/lib/lib.es2020.bigint.d.ts",
      "sha256": "d6d7ae4d1f1f3772e2a3cde568ed08991a8ae34a080ff1151af28b7f798e22ca"
    },
    {
      "path": "lib.es2020.intl.d.ts",
      "npm": "typescript/lib/lib.es2020.intl.d.ts",
      "sha256": "639e512c0dfc3fad96a84caad71b8834d66329a1f28dc95e3946c9b58176c73a"
    },
    {
      "path": "lib.es2020.date.d.ts",
      "npm": "typescript/lib/lib.es2020.date.d.ts",
      "sha256": "063600664504610fe3e99b717a1223f8b1900087fab0b4cad1496a114744f8df"
    },
    {
      "path": "lib.es2020.number.d.ts",
      "npm": "typescript/lib/lib.es2020.number.d.ts",
      "sha256": "368af93f74c9c932edd84c58883e736c9e3d53cec1fe24c0b0ff451f529ceab1"
    },
    {
      "path": "lib.es2020.promise.d.ts",
      "npm": "typescript/lib/lib.es2020.promise.d.ts",
      "sha256": "934019d7e3c81950f9a8426d093458b65d5aff2c7c1511233c0fd5b941e608ab"
    },
    {
      "path": "lib.es2020.sharedmemory.d.ts",
      "npm": "typescript/lib/lib.es2020.sharedmemory.d.ts",
      "sha256": "52ada8e0b6e0482b728070b7639ee42e83a9b1c22d205992756fe020fd9f4a47"
    },
    {
      "path": "lib.es2020.string.d.ts",
      "npm": "typescript/lib/lib.es2020.string.d.ts",
      "sha256": "3bdefe1bfd4d6dee0e26f928f93ccc128f1b64d5d501ff4a8cf3c6371200e5e6"
    },
    {
      "path": "lib.es2020.symbol.wellknown.d.ts",
      "npm": "typescript/lib/lib.es2020.symbol.wellknown.d.ts",
      "sha256": "59fb2c069260b4ba00b5643b907ef5d5341b167e7d1dbf58dfd895658bda2867"
    },
    {
      "path": "lib.es2021.promise.d.ts",
      "npm": "typescript/lib/lib.es2021.promise.d.ts",
      "sha256": "af3dd424cf267428f30ccfc376f47a2c0114546b55c44d8c0f1d57d841e28d74"
    },
    {
      "path": "lib.es2021.string.d.ts",
      "npm": "typescript/lib/lib.es2021.string.d.ts",
      "sha256": "995c005ab91a498455ea8dfb63aa9f83fa2ea793c3d8aa344be4a1678d06d399"
    },
    {
      "path": "lib.es2021.weakref.d.ts",
      "npm": "typescript/lib/lib.es2021.weakref.d.ts",
      "sha256": "959d36cddf5e7d572a65045b876f2956c973a586da58e5d26cde519184fd9b8a"
    },
    {
      "path": "lib.es2021.intl.d.ts",
      "npm": "typescript/lib/lib.es2021.intl.d.ts",
      "sha256": "965f36eae237dd74e6cca203a43e9ca801ce38824ead814728a2807b1910117d"
    },
    {
      "path": "lib.es2022.array.d.ts",
      "npm": "typescript/lib/lib.es2022.array.d.ts",
      "sha256": "3925a6c820dcb1a06506c90b1577db1fdbf7705d65b62b99dce4be75c637e26b"
    },
    {
      "path": "lib.es2022.error.d.ts",
      "npm": "typescript/lib/lib.es2022.error.d.ts",
      "sha256": "0a3d63ef2b853447ec4f749d3f368ce642264246e02911fcb1590d8c161b8005"
    },
    {
      "path": "lib.es2022.intl.d.ts",
      "npm": "typescript/lib/lib.es2022.intl.d.ts",
      "sha256": "8cdf8847677ac7d20486e54dd3fcf09eda95812ac8ace44b4418da1bbbab6eb8"
    },
    {
      "path": "lib.es2022.object.d.ts",
      "npm": "typescript/lib/lib.es2022.object.d.ts",
      "sha256": "8444af78980e3b20b49324f4a16ba35024fef3ee069a0eb67616ea6ca821c47a"
    },
    {
      "path": "lib.es2022.regexp.d.ts",
      "npm": "typescript/lib/lib.es2022.regexp.d.ts",
      "sha256": "b4b67b1a91182421f5df999988c690f14d813b9850b40acd06ed44691f6727ad"
    },
    {
      "path": "lib.es2022.string.d.ts",
      "npm": "typescript/lib/lib.es2022.string.d.ts",
      "sha256": "3287d9d085fbd618c3971944b65b4be57859f5415f495b33a6adc994edd2f004"
    },
    {
      "path": "lib.es2023.array.d.ts",
      "npm": "typescript/lib/lib.es2023.array.d.ts",
      "sha256": "df83c2a6c73228b625b0beb6669c7ee2a09c914637e2d35170723ad49c0f5cd4"
    },
    {
      "path": "lib.es2023.collection.d.ts",
      "npm": "typescript/lib/lib.es2023.collection.d.ts",
      "sha256": "436aaf437562f276ec2ddbee2f2cdedac7664c1e4c1d2c36839ddd582eeb3d0a"
    },
    {
      "path": "lib.es2023.intl.d.ts",
      "npm": "typescript/lib/lib.es2023.intl.d.ts",
      "sha256": "8e3c06ea092138bf9fa5e874a1fdbc9d54805d074bee1de31b99a11e2fec239d"
    },
    {
      "path": "lib.es2024.arraybuffer.d.ts",
      "npm": "typescript/lib/lib.es2024.arraybuffer.d.ts",
      "sha256": "87dc0f382502f5bbce5129bdc0aea21e19a3abbc19259e0b43ae038a9fc4e326"
    },
    {
      "path": "lib.es2024.collection.d.ts",
      "npm": "typescript/lib/lib.es2024.collection.d.ts",
      "sha256": "b1cb28af0c891c8c96b2d6b7be76bd394fddcfdb4709a20ba05a7c1605eea0f9"
    },
    {
      "path": "lib.es2024.object.d.ts",
      "npm": "typescript/lib/lib.es2024.object.d.ts",
      "sha256": "2fef54945a13095fdb9b84f705f2b5994597640c46afeb2ce78352fab4cb3279"
    },
    {
      "path": "lib.es2024.promise.d.ts",
      "npm": "typescript/lib/lib.es2024.promise.d.ts",
      "sha256": "ac77cb3e8c6d3565793eb90a8373ee8033146315a3dbead3bde8db5eaf5e5ec6"
    },
    {
      "path": "lib.es2024.regexp.d.ts",
      "npm": "typescript/lib/lib.es2024.regexp.d.ts",
      "sha256": "56e4ed5aab5f5920980066a9409bfaf53e6d21d3f8d020c17e4de584d29600ad"
    },
    {
      "path": "lib.es2024.sharedmemory.d.ts",
      "npm": "typescript/lib/lib.es2024.sharedmemory.d.ts",
      "sha256": "4ece9f17b3866cc077099c73f4983bddbcb1dc7ddb943227f1ec070f529dedd1"
    },
    {
      "path": "lib.es2024.string.d.ts",
      "npm": "typescript/lib/lib.es2024.string.d.ts",
      "sha256": "0a6282c8827e4b9a95f4bf4f5c205673ada31b982f50572d27103df8ceb8013c"
    },
    {
      "path": "lib.esnext.intl.d.ts",
      "npm": "typescript/lib/lib.esnext.intl.d.ts",
      "sha256": "811c71eee4aa0ac5f7adf713323a5c41b0cf6c4e17367a34fbce379e12bbf0a4"
    },
    {
      "path": "lib.esnext.decorators.d.ts",
      "npm": "typescript/lib/lib.esnext.decorators.d.ts",
      "sha256": "d4b1d2c51d058fc21ec2629fff7a76249dec2e36e12960ea056e3ef89174080f"
    },
    {
      "path": "lib.esnext.disposable.d.ts",
      "npm": "typescript/lib/lib.esnext.disposable.d.ts",
      "sha256": "51ad4c928303041605b4d7ae32e0c1ee387d43a24cd6f1ebf4a2699e1076d4fa"
    },
    {
      "path": "lib.esnext.collection.d.ts",
      "npm": "typescript/lib/lib.esnext.collection.d.ts",
      "sha256": "e3a2a0cee0f03ffdde24d89660eba2685bfbdeae955a6c67e8c4c9fd28928eeb"
    },
    {
      "path": "lib.esnext.array.d.ts",
      "npm": "typescript/lib/lib.esnext.array.d.ts",
      "sha256": "1c9319a09485199c1f7b0498f2988d6d2249793ef67edda49d1e584746be9032"
    },
    {
      "path": "lib.esnext.iterator.d.ts",
      "npm": "typescript/lib/lib.esnext.iterator.d.ts",
      "sha256": "22adec94ef7047a6c9d1af3cb96be87a335908bf9ef386ae9fd50eeb37f44c47"
    },
    {
      "path": "lib.esnext.promise.d.ts",
      "npm": "typescript/lib/lib.esnext.promise.d.ts",
      "sha256": "60037901da1a425516449b9a20073aa03386cce92f7a1fd902d7602be3a7c2e9"
    },
    {
      "path": "lib.esnext.float16.d.ts",
      "npm": "typescript/lib/lib.esnext.float16.d.ts",
      "sha256": "196cb558a13d4533a5163286f30b0509ce0210e4b316c56c38d4c0fd2fb38405"
    },
    {
      "path": "lib.esnext.error.d.ts",
      "npm": "typescript/lib/lib.esnext.error.d.ts",
      "sha256": "73f78680d4c08509933daf80947902f6ff41b6230f94dd002ae372620adb0f60"
    },
    {
      "path": "lib.esnext.sharedmemory.d.ts",
      "npm": "typescript/lib/lib.esnext.sharedmemory.d.ts",
      "sha256": "c5239f5c01bcfa9cd32f37c496cf19c61d69d37e48be9de612b541aac915805b"
    },
    {
      "path": "lib.dom.d.ts",
      "npm": "typescript/lib/lib.dom.d.ts",
      "sha256": "080941d9f9ff9307f7e27a83bcd888b7c8270716c39af943532438932ec1d0b9"
    },
    {
      "path": "lib.dom.iterable.d.ts",
      "npm": "typescript/lib/lib.dom.iterable.d.ts",
      "sha256": "2e80ee7a49e8ac312cc11b77f1475804bee36b3b2bc896bead8b6e1266befb43"
    }
  ]
};
