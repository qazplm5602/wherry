# 설정

[English](./configuration.md) | 한국어

wherry는 파일 두 개를 읽습니다. 설정 파일에는 무엇을 배포할지, `.env.<profile>`에는 어느 서버에 배포할지 적습니다. 명령과 옵션은 [CLI](./cli.ko.md)를 참고하세요.

## 최소 예시

`wherry.config.json`:

```json
{
    "source": "./dist"
}
```

같은 폴더의 `.env.prod`:

```ini
SSH_HOST=user@host
TARGET_PATH=/var/www/my-app
BACKUP_DIR=/home/user/backups/my-app
```

전체 예시는 [examples/](../examples/)에 있습니다.

## 파일 위치

`-c`가 없으면 현재 폴더와 `deploy/`에서 `wherry.config.json` 또는 `wherry.config.mjs`를 찾습니다. 상위 폴더는 찾지 않습니다. 파일이 둘 이상이거나 `wherry.config.js`, `.cjs` 파일이 있으면 중단합니다.

`-c <path>`로는 이름과 관계없이 `.json`, `.mjs` 파일을 지정할 수 있습니다. 경로는 현재 폴더 기준입니다.

## 값의 출처

| 출처 | 정하는 것 |
| --- | --- |
| 설정 파일 | 배포 대상과 방식: [전체 키](#설정-키) |
| `.env.<profile>` | 서버 주소와 서버 경로 |
| 명령줄 | 프로필 이름, 설정 파일 경로, 언어, `--dry-run`, `--yes` 같은 명령별 옵션 |

서버 정보는 설정 파일 옆의 `.env.<profile>`에서만 읽습니다. `SSH_HOST` 같은 셸 환경 변수는 무시하므로 CI에서는 이 파일을 만들어야 합니다. 파일에 적은 값은 `build` 명령에도 전달되지 않습니다. `.mjs` 설정에서는 [함수 export](#함수-export)로 읽을 수 있습니다.

`.env.*`와 SSH 개인 키는 git에 올리지 마세요. `git`을 설정했다면 추적하지 않는 파일만 있어도 배포가 중단됩니다.

## `.env.<profile>` 키

`wherry deploy prod`는 `.env.prod`를 읽습니다. 프로필 이름에는 영문자, 숫자, `_`, `-`를 쓸 수 있습니다.

| 키 | 필수 | 설명 |
| --- | --- | --- |
| `SSH_HOST` | 예 | `user@host`, 호스트 이름, 또는 SSH 설정의 별칭 |
| `SSH_PORT` | 아니요 | 1~65535 |
| `SSH_KEY` | 아니요 | 개인 키 파일. 절대 경로, `~/`로 시작하는 경로, `.env.<profile>` 기준 상대 경로를 쓸 수 있습니다. 지정하면 이 키만 사용합니다 |
| `TARGET_PATH` | 예 | 서버에서 교체할 파일 또는 폴더. 부모 폴더가 있어야 합니다 |
| `BACKUP_DIR` | 예 | 백업 폴더. `TARGET_PATH` 바깥에 두세요 |
| `LOG_PATH` | 아니요 | 서버 로그 파일. 잠금을 만든 배포와 롤백마다 한 줄씩 추가합니다 |

서버 경로는 절대 경로여야 하며 `/`는 쓸 수 없고 `.`, `..`, 빈 구간(`//`)을 넣을 수 없습니다.

wherry는 `BACKUP_DIR`을 만들지 않습니다. 폴더가 없는데 대상이 이미 있으면 백업 단계에서 배포가 실패합니다. SSH 사용자가 쓸 수 있는 폴더를 미리 만드세요.

## 설정 키

| 키 | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `$schema` | string | 없음 | 에디터가 사용할 스키마 경로 |
| `root` | string | 설정 파일 폴더 | 상대 경로, `build`, git의 기준 폴더 |
| `source` | string | 필수 | 배포할 파일, 폴더 또는 glob |
| `type` | `"auto"`, `"dir"`, `"file"` | `"auto"` | `source`의 예상 종류 |
| `git` | object | 사용 안 함 | git 상태 확인 |
| `git.branch` | string | `git`에서 필수 | 배포할 때 있어야 하는 브랜치 |
| `build` | string | 사용 안 함 | 로컬 빌드 명령 |
| `after` | string | 사용 안 함 | 교체 후 서버에서 실행할 명령 |
| `health` | object | 사용 안 함 | `after` 다음에 실행하는 헬스 체크 |
| `health.command` | string | `health`에서 필수 | 정상이면 0으로 끝나는 서버 명령 |
| `health.timeout` | 0보다 큰 number (초) | `60` | 재시도하는 전체 시간 |
| `health.interval` | 0보다 큰 number (초) | `3` | 시도 사이의 대기 시간 |
| `health.autoRollback` | boolean | `false` | 배포 후 헬스 체크에 실패하면 롤백 |
| `backup` | object | `{}` | 백업 보관 설정 |
| `backup.keep` | 1 이상의 정수 | `10` | 보관할 백업 수 |
| `ignore` | string 또는 string[] | 없음 | 폴더 배포에서 제외할 항목 |
| `log` | object | 사용 안 함 | 로컬 로그 |
| `log.dir` | string | `"logs"` | 로컬 로그 폴더 |
| `log.keep` | 0 이상의 정수 | `20` | 보관할 로그 파일 수. `0`은 전체 보관 |

## 키별 상세

### `root`

설정 파일이 있는 폴더를 기준으로 한 경로이며, 존재하는 폴더여야 합니다. `source`, `ignore` 파일, `log.dir`의 기준이 되고 `build`와 git 명령도 이 폴더에서 실행합니다.

설정 파일이 `deploy/`에 있으면 `root` 기본값도 `deploy/`입니다. 대부분 `"root": ".."`가 필요합니다. `.env.<profile>`은 계속 설정 파일 옆에 둡니다.

### `source`

`root` 기준 경로입니다. `./build/libs/app-*.jar` 같은 glob은 정확히 하나와 일치해야 합니다. 경로는 `build`가 끝난 뒤에 찾습니다.

### `type`

`auto`는 `source`의 종류를 그대로 따릅니다. `dir`이나 `file`을 지정하면 `source`의 종류가 다를 때 중단합니다. 서버에 있는 대상의 종류가 달라도 중단합니다.

폴더를 배포하면 대상 폴더 전체가 교체됩니다. 서버에만 있던 파일과 `ignore`로 제외한 파일은 교체 후 남지 않습니다.

업로드한 파일 권한은 644, 폴더 권한은 755가 되어 실행 권한이 사라집니다. 스크립트는 `bash run.sh`처럼 인터프리터로 실행하거나 `after`에서 권한을 다시 지정하세요.

### `git`

`git.branch`를 설정하면 해당 브랜치에 있고, 작업 트리에 변경 사항이 없고(추적하지 않는 파일 포함), 푸시하지 않은 커밋이 없어야 배포합니다. 원격 저장소는 `origin`을 사용합니다.

브랜치가 뒤처져 있으면 확인 프롬프트를 통과한 뒤에 `git pull --ff-only`를 실행합니다. 따라서 확인 화면의 커밋과 실제로 배포하는 커밋이 다를 수 있습니다.

### `build`

`root`에서 `sh -c`로 실행합니다. 0이 아닌 코드로 끝나면 배포를 중단합니다.

`WHERRY_PROFILE`에 프로필 이름이 들어 있어 프로필마다 다르게 빌드할 수 있습니다.

```json
{
    "source": "./dist",
    "build": "npm run build:$WHERRY_PROFILE"
}
```

wherry가 명령줄의 프로필로 설정하며, 셸에 같은 이름의 값이 있어도 덮어씁니다. 서버에서 실행하는 `after`와 `health.command`에서는 쓸 수 없습니다.

### `after`

배포와 롤백에서 교체 후 서버의 `bash`로 실행합니다. 배포 중에 `after`가 실패하면 자동으로 롤백하지 않으며 새 버전이 그대로 남습니다.

`after`와 `health.command`에는 같은 규칙이 적용됩니다.

- `set -u`로 실행하고 `set -e`는 쓰지 않습니다. 마지막 명령의 종료 상태만 반영하므로 여러 단계는 `&&`로 연결하세요.
- 입력을 받을 수 없습니다. 표준 입력을 읽는 명령은 wherry 스크립트의 나머지를 읽어 버려 종료 코드 3으로 끝날 수 있습니다. 이런 명령에는 `< /dev/null`을 붙이세요.
- `sudo`는 비밀번호 없이 실행할 수 있어야 합니다.

### `health`

`health.command`가 성공하거나 `timeout`이 지날 때까지 `interval` 간격으로 다시 실행합니다. `timeout`은 이미 실행 중인 명령을 끊지 않습니다. `curl -fsS --max-time 5 http://127.0.0.1:8080/health`처럼 명령 자체에 제한 시간을 두세요.

`autoRollback`은 `deploy`의 헬스 체크가 실패했을 때만 동작합니다. 이번 배포에서 만든 백업으로 롤백하고 `after`를 다시 실행하며, 실패한 버전은 삭제합니다. 기존 대상이 없어 백업이 생성되지 않은 첫 배포에서는 롤백하지 않습니다. 롤백에 성공해도 종료 코드는 1입니다.

### `backup`

배포할 때마다 현재 대상을 `BACKUP_DIR`에 `<name>_<YYYYMMDDHHmmss>` 이름으로 복사합니다. 시각은 서버 기준입니다. `<name>`은 `TARGET_PATH`의 마지막 이름으로, `/var/www/my-app`이면 `my-app_20260410120000`이 됩니다. 롤백할 때는 교체되는 현재 상태를 `rollback_<name>_<YYYYMMDDHHmmss>`로 백업합니다. `backup.keep`은 두 종류에 따로 적용합니다.

### `ignore`

문자열은 제외 목록 파일의 경로(`root` 기준)이고, 배열은 패턴 목록입니다. 둘 다 rsync의 exclude 문법을 따르며 폴더 배포에만 적용합니다. 빈 문자열이나 빈 배열은 오류이므로 제외할 항목이 없으면 키를 생략하세요.

```json
{
    "source": "./dist",
    "ignore": [".DS_Store", "*.map"]
}
```

### `log`

`log`가 없으면 로컬 로그를 남기지 않습니다. `"log": {}`만 적으면 기본값으로 기록합니다. 배포, dry-run, 롤백마다 `<command>-<날짜>-<시각>.log` 파일을 만들고 rsync 파일 목록을 포함한 명령 출력을 기록합니다. 시각은 로컬 기준이고, `log.keep`은 세 종류를 합쳐서 셉니다. `doctor`는 로그를 남기지 않습니다.

`git`을 설정했다면 로그 폴더를 `.gitignore`에 추가하세요. 로그 파일은 작업 트리를 확인하기 전에 만들어집니다.

`.env.<profile>`에 추가로 적은 키 중 이름이 비밀 값처럼 보이는 것(`*_TOKEN`, `*_PASSWORD` 등)은 값이 4자 이상이면 로컬 로그에서 가립니다.

## `.mjs` 설정

값을 계산해야 할 때는 `.mjs`를 사용합니다. 일반 객체나 함수를 default export해야 합니다.

```js
/** @type {import("wherry").RawConfig} */
const config = {
    source: "./build/libs/app-*.jar",
    type: "file",
    build: process.env.SKIP_BUILD === "1" ? undefined : "./gradlew bootJar",
};

export default config;
```

`process.env`에는 셸 환경 변수와 `WHERRY_PROFILE`이 있고 `.env.<profile>`의 값은 없습니다. import는 `node:` 내장 모듈과 `.js`, `.mjs` 상대 경로만 사용하세요. import를 해석할 수 없으면 중단합니다.

wherry API로 여러 프로필을 배포한다면 [함수 export](#함수-export)의 `profile`을 사용하세요. 객체 export나 `$WHERRY_PROFILE`을 사용한다면 프로필마다 별도 프로세스로 실행하세요. `WHERRY_PROFILE`은 프로세스 전체가 공유하고 Node.js는 설정 파일을 캐시하므로, 한 프로세스에서 실행하면 다른 프로필로 빌드될 수 있습니다.

### 함수 export

프로필 이름이나 `.env.<profile>`의 값을 쓰려면 함수를 export합니다.

```js
/** @type {import("wherry").ConfigFunction} */
export default ({profile, env}) => {
    if (!env.HEALTH_URL) {
        throw new Error(`.env.${profile}에 HEALTH_URL이 없습니다`);
    }
    return {
        source: "./dist",
        build: `npm run build:${profile}`,
        health: {command: `curl -fsS --max-time 5 '${env.HEALTH_URL}'`},
    };
};
```

| 인자 | 값 |
| --- | --- |
| `profile` | 프로필 이름 |
| `env` | `.env.<profile>`의 모든 값(문자열). 셸 환경 변수는 들어 있지 않습니다 |

함수는 설정 객체를 반환해야 하며 `async` 함수도 쓸 수 있습니다. 함수에서 오류가 발생하면 아무것도 실행하지 않고 중단합니다.

없는 키는 `undefined`이므로 필요한 키는 직접 확인하세요. `build`, `after`, `health.command`에 넣은 값은 명령의 일부가 됩니다. 비밀 값은 명령에 넣지 마세요. 터미널 출력에서는 가려지지 않고, 로컬 로그에서도 [일부 키의 값만](#log) 가려집니다.

## 에디터 자동 완성

`$schema`에 설치된 패키지의 스키마를 설정 파일 기준 상대 경로로 적습니다. 설정 파일이 `deploy/`에 있으면 `../`로 시작합니다.

```json
{
    "$schema": "./node_modules/wherry/schemas/wherry.schema.json",
    "source": "./dist"
}
```

## 검증 오류

명령을 실행하기 전에 설정 파일과 `.env.<profile>`을 검증하며, 잘못된 값이 있으면 종료 코드 1로 중단합니다. `health.timout`처럼 모르는 키가 있어도 중단합니다. `wherry doctor <profile>`로 같은 검증만 해 볼 수 있습니다.
