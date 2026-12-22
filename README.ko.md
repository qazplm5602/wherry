<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg" />
    <img src="./assets/logo-light.svg" alt="wherry" width="320" />
  </picture>
</h1>

<p align="center">
  CI 없는 환경을 위한 SSH 배포/롤백 도구
</p>

<p align="center">
  <a href="#빠른-시작">빠른 시작</a> ·
  <a href="./docs/cli.ko.md">CLI</a> ·
  <a href="./docs/configuration.ko.md">설정</a> ·
  <a href="./examples/">예제</a>
</p>

<p align="center">
  <sub><a href="./README.md">🇺🇸 English</a> | 🇰🇷 한국어</sub>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/wherry"><img src="https://img.shields.io/npm/v/wherry?logo=npm&style=flat-square" alt="npm version" /></a>
  <a href="./package.json"><img src="https://img.shields.io/node/v/wherry?logo=nodedotjs&style=flat-square" alt="node version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/npm/l/wherry?style=flat-square" alt="license" /></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square" alt="zero dependencies" /></a>
</p>

> **상태: 출시 전.** 동작이 변경될 수 있습니다.

```sh
wherry deploy prod
wherry rollback prod
```

로컬 환경을 확인하는 `wherry doctor`의 출력입니다.

```text
  DOCTOR
────────────────────────────────────────────────────────────────
 ✔ Node.js  v24.14.0                                        0.0s
 ✔ Git      2.54.0                                          0.0s
 ✔ SSH      OpenSSH_10.6p1                                  0.0s
 ✔ rsync    openrsync                                       0.0s
────────────────────────────────────────────────────────────────
  진단 통과   4개 항목 통과  0.0s
```

## 왜 wherry인가

CI를 돌릴 수 없고, 서버에 큰 도구를 설치하기 어려운 환경을 위해 만들었습니다.

- **쓰던 경로에 그대로 배포**: 심볼릭 링크나 릴리스 폴더가 필요 없습니다.
- **내 PC에서 빌드**: 결과물만 올리므로 서버에 Git이나 빌드 도구가 없어도 됩니다.
- **백업과 롤백**: 배포할 때 이전 버전을 백업해 두고, 명령 하나로 롤백합니다.
- **npm 의존성 0개**: Node.js 내장 모듈만 사용합니다.

## 요구 사항

- 로컬: Node.js `>=22`, `ssh`, `rsync`. 설정에 `git`을 쓰면 `git`도 필요합니다
- 서버: `bash`, `base64`, `rsync`가 있는 Linux. 비밀번호 입력 없이 SSH로 접속할 수 있어야 합니다

## 설치

```sh
npm install --save-dev wherry
npx wherry --help
```

## 빠른 시작

**1. 설정.** 프로젝트에 `wherry.config.json`을 만듭니다.

```json
{
    "source": "./dist"
}
```

**2. 서버 정보.** 같은 폴더에 `.env.prod`를 만들고 `.gitignore`에 `.env.*`를 추가합니다.

```ini
SSH_HOST=user@host
TARGET_PATH=/var/www/my-app
BACKUP_DIR=/home/user/backups/my-app
```

**3. 백업 폴더.** wherry가 만들지 않으므로 직접 만듭니다.

```sh
ssh user@host mkdir -p /home/user/backups/my-app
```

**4. 진단, 미리 보기, 배포.** SSH 사용자에게 `TARGET_PATH` 부모 폴더의 쓰기 권한이 필요합니다.

```sh
npx wherry doctor prod --remote
npx wherry deploy prod --dry-run
npx wherry deploy prod
```

`deploy`는 `prod`를 입력해야 시작합니다. `--yes`를 붙이면 이 확인을 건너뜁니다.

**5. 롤백.**

```sh
npx wherry rollback prod
```

대상이 없던 서버에 처음 배포하면 백업이 생기지 않아 롤백할 수 없습니다.

## 서버에서 일어나는 일

wherry는 대상 옆에 잠금을 만들고 `<target>.tmp`에 업로드합니다. 현재 대상을 `BACKUP_DIR`에 복사한 뒤 새 버전을 대상 경로로 옮깁니다. `after` 명령과 헬스 체크를 설정했다면 이어서 실행합니다.

첫 배포 전에 알아 두세요.

- **폴더 배포는 대상을 통째로 교체합니다.** 서버에만 있던 파일과 `ignore`로 제외한 파일은 새 폴더에 없습니다.
- **파일 권한이 새로 지정됩니다.** 파일은 644, 폴더는 755가 되어 실행 권한이 사라집니다.
- **`BACKUP_DIR`이 있어야 합니다.** 대상이 있는데 백업 폴더가 없으면 배포가 실패합니다.
- **교체하는 동안 대상이 잠깐 없습니다.** `mv`를 두 번 실행하기 때문입니다.

## 하지 않는 것

- 다중 서버 오케스트레이션
- 프레임워크별 레시피
- 원격 빌드
- Windows 대상 서버
- 무중단 폴더 교체

## 문서

- [CLI](./docs/cli.ko.md): 명령, 옵션, 종료 코드, 복구
- [설정](./docs/configuration.ko.md): 설정 파일과 `.env.<profile>`
- [예시](./examples/)

## 기여 & 라이선스

기여를 환영합니다. [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고하세요.
[MIT 라이선스](./LICENSE)로 배포됩니다.
