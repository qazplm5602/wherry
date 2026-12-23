<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg" />
    <img src="./assets/logo-light.svg" alt="wherry" width="320" />
  </picture>
</h1>

<p align="center">
  CI/CD 없는 환경을 위한 SSH 배포/롤백 도구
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

> 초기 개발 단계입니다. 사용법과 설정 형식이 변경될 수 있습니다.

<p align="center">
  <img src="./assets/demo.ko.gif" alt="wherry로 prod에 배포한 뒤 롤백하는 모습" width="720" />
</p>

## 만든 이유

CI/CD까지 구축하기에는 부담스럽고 서버 환경을 자유롭게 변경하기도 어려운 프로젝트를 위해 만들었습니다.

- **기존 경로에 그대로 배포**: 심볼릭 링크나 릴리스 폴더가 필요 없습니다.
- **로컬에서 빌드**: 결과물만 올리므로 서버에 Git이나 빌드 도구가 없어도 됩니다.
- **백업과 롤백**: 배포할 때 이전 버전을 백업해 두고, 명령 하나로 롤백합니다.
- **npm 의존성 0개**: Node.js 내장 모듈만 사용합니다.

## 요구 사항

- 로컬: Node.js 22 이상, `ssh`, `rsync`, `git`(설정에서 사용할 때만)
- 서버: Linux, `bash`, `base64`, `rsync`
- 접속: SSH 키 인증(`ssh-copy-id user@host`로 등록)

## 설치

```sh
npm install --save-dev wherry
npx wherry --help
```

## 빠른 시작

**1. 설정 파일 만들기**

프로젝트에 `wherry.config.json`을 만드세요.

```json
{
    "source": "./dist"
}
```

**2. 서버 정보 입력**

같은 폴더에 `.env.prod`를 만들고 `.gitignore`에 `.env.*`를 추가하세요.

```ini
SSH_HOST=user@host
TARGET_PATH=/var/www/my-app
BACKUP_DIR=/home/user/backups/my-app
```

**3. 백업 폴더 만들기**

wherry는 백업 폴더를 자동으로 생성하지 않습니다. 다음 명령으로 직접 만드세요.

```sh
ssh user@host mkdir -p /home/user/backups/my-app
```

**4. 진단, 미리 보기, 배포**

SSH 사용자에게 `TARGET_PATH` 부모 폴더의 쓰기 권한이 필요합니다.

```sh
npx wherry doctor prod --remote
npx wherry deploy prod --dry-run
npx wherry deploy prod
```

`deploy`를 실행하면 확인을 위해 `prod`를 입력해야 합니다. `--yes`를 사용하면 이 과정을 생략합니다.

**5. 롤백**

```sh
npx wherry rollback prod
```

첫 배포 시 서버에 기존 대상이 없으면 백업이 생성되지 않으므로 롤백할 수 없습니다.

## 서버에서 일어나는 일

wherry는 대상(`TARGET_PATH`)의 부모 폴더에 잠금(`wherry.lock`)을 만들고, 새 버전을 `<target>.tmp`에 업로드합니다. 현재 대상을 `BACKUP_DIR`에 복사한 뒤 새 버전을 대상 경로로 옮깁니다. `after` 명령과 헬스 체크를 설정했다면 이어서 실행합니다.

첫 배포 전에 알아 두세요.

- **폴더 배포는 대상 전체를 교체합니다.** 서버에만 있던 파일과 `ignore`로 제외한 파일은 교체 후 남지 않습니다.
- **파일 권한이 재설정됩니다.** 파일은 644, 폴더는 755로 설정되므로 기존 실행 권한은 유지되지 않습니다.
- **`BACKUP_DIR`이 미리 있어야 합니다.** 기존 대상이 있는데 백업 폴더가 없으면 배포가 실패합니다.
- **교체 중에는 대상 경로가 일시적으로 존재하지 않습니다.** `mv`를 두 번 실행하므로 그 사이에 들어온 요청은 실패할 수 있습니다.

## 지원하지 않는 기능

- 여러 서버에 동시 배포
- 프레임워크별 배포 설정 자동 구성
- 서버에서 빌드
- Windows 서버에 배포
- 무중단 배포

## 문서

- [CLI](./docs/cli.ko.md): 명령, 옵션, 종료 코드, 복구
- [설정](./docs/configuration.ko.md): 설정 파일과 `.env.<profile>`
- [예제](./examples/)

## 기여 & 라이선스

기여를 환영합니다. [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고하세요.
[MIT 라이선스](./LICENSE)로 배포됩니다.
