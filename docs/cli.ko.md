# CLI

[English](./cli.md) | 한국어

설정 파일과 `.env.<profile>`은 [설정](./configuration.ko.md)을 참고하세요.

## 호출 형식

```sh
npx wherry <command> [arguments] [options]
```

`npx wherry`만 실행하거나 `-h`를 붙이면 도움말을 출력합니다. 아래 예시에서는 `npx`를 생략합니다.

## 명령 요약

| 명령 | 서버 변경 | 확인 프롬프트 |
| --- | --- | --- |
| `deploy <profile>` | 함 (`--dry-run`이면 안 함) | 있음 (`--dry-run`, `--yes`면 없음) |
| `rollback <profile> [backup]` | 함 | 있음 (`--yes`면 없음) |
| `doctor [profile]` | 안 함 | 없음 |

## 공통 플래그

| 플래그 | 기본값 | 설명 |
| --- | --- | --- |
| `-c, --config <path>` | [자동 탐색](./configuration.ko.md#파일-위치) | 설정 파일 |
| `--locale <en\|ko>` | [환경 변수](#언어와-색상) | 출력 언어 |
| `-h, --help` | | 전체 또는 명령별 도움말 |
| `-v, --version` | | 버전 |

## deploy

로컬에서 빌드해 업로드한 뒤 대상을 교체합니다.

```sh
wherry deploy <profile> [options]
```

아래 단계를 시작하기 전에 프로필, 대상, 백업 폴더를 보여 줍니다. `git`을 설정했다면 브랜치와 최신 커밋도 표시합니다. 프로필 이름을 입력해야 진행합니다. 1단계의 pull은 이 화면 다음에 실행되므로 표시한 커밋과 배포하는 커밋이 다를 수 있습니다.

1. git 상태를 확인하고, 브랜치가 뒤처져 있으면 `git pull --ff-only`를 실행합니다(`git` 설정 시).
2. `build`를 실행합니다.
3. `source`가 있고 `type`이 맞는지 확인합니다.
4. 서버에 잠금을 만듭니다. 대상이 없고 `.old`가 남아 있으면 대상을 복구하고, 남은 `.tmp`와 `.old`를 삭제합니다.
5. rsync로 `<target>.tmp`에 업로드하고 권한을 지정합니다.
6. 현재 대상을 `BACKUP_DIR`에 복사합니다. 첫 배포에서는 건너뜁니다.
7. 교체합니다. 대상을 `<target>.old`로 옮기고, `.tmp`를 대상 경로로 옮긴 뒤 `.old`를 삭제합니다.
8. `after`를 실행합니다.
9. 헬스 체크를 실행합니다.
10. 잠금을 해제합니다.

교체는 `mv` 두 번으로 이루어지므로 그 사이에 대상이 잠깐 없습니다. 무중단 배포가 아닙니다.

잠금은 대상의 부모 폴더에 `wherry.lock`으로 만듭니다. SSH 사용자에게 부모 폴더 쓰기 권한이 필요하고, 부모 폴더가 같은 대상끼리는 동시에 배포할 수 없습니다.

| 플래그 | 기본값 | 설명 |
| --- | --- | --- |
| `--dry-run` | 꺼짐 | 서버를 변경하지 않고 [미리 보기](#dry-run) |
| `--yes` | 꺼짐 | 확인 건너뛰기 |

```sh
wherry deploy prod --dry-run
wherry deploy prod
wherry deploy prod --yes
```

실패했을 때:

- 7단계 전: 대상은 교체되지 않습니다.
- 7단계: 이전 버전으로 복구합니다. 복구도 실패하면 복구 명령을 출력하고 종료 코드 3으로 끝납니다.
- 8단계: 자동으로 롤백하지 않습니다. 새 버전이 남고 헬스 체크는 실행하지 않습니다.
- 9단계: [`health.autoRollback`](./configuration.ko.md#health)을 켜지 않았다면 새 버전이 남습니다. 자동 롤백은 이 경우에만 동작하고 첫 배포에는 없습니다. 롤백에 성공해도 종료 코드는 1입니다.

백업, 교체, `after` 중에 Ctrl+C를 누르면 해당 단계를 마친 뒤 중단합니다.

## rollback

백업으로 롤백합니다.

```sh
wherry rollback <profile> [backup] [options]
```

확인 화면에 어떤 백업을 사용할지 표시합니다.

1. `deploy`처럼 잠금을 만들고 남은 파일을 처리합니다.
2. 백업을 `<target>.tmp`에 복사합니다.
3. 현재 대상을 `rollback_*` 이름으로 백업합니다.
4. 교체합니다.
5. `after`를 실행합니다.
6. 헬스 체크를 실행합니다. 여기서는 자동 롤백이 동작하지 않습니다.

| 인자·플래그 | 기본값 | 설명 |
| --- | --- | --- |
| `[backup]` | 최신 배포 백업 | `BACKUP_DIR`에 있는 백업 이름 |
| `--yes` | 꺼짐 | 확인 건너뛰기 |

`[backup]`을 생략하면 항상 배포 때 만든 백업 중 가장 최신 것을 사용합니다. 다시 실행해도 같은 백업을 적용하며 더 과거로 가지 않습니다. 그 전 버전이 필요하면 백업 이름을 지정하세요. 롤백을 취소하려면 `rollback_*` 백업을 지정합니다. 이 백업은 배포 백업과 [보관 개수를 따로 셉니다](./configuration.ko.md#backup).

```sh
wherry rollback prod
wherry rollback prod my-app_20260410120000
```

실패했을 때: 교체와 `after` 실패는 `deploy`와 같게 처리합니다. 사용할 백업이 없으면 대상을 변경하지 않고 중단합니다.

## doctor

실행 환경을 진단합니다. 실패한 항목이 있어도 멈추지 않고 나머지를 계속 확인합니다.

```sh
wherry doctor [profile] [options]
```

1. Node.js를 확인합니다.
2. 설정 파일과 `.env.<profile>`을 읽습니다(프로필 지정 시).
3. 로컬의 `git`, `ssh`, `rsync`를 확인합니다.
4. `--remote`를 붙이면 SSH 접속, 서버의 rsync, 대상 부모 폴더와 `BACKUP_DIR`, 남아 있는 잠금·`.tmp`·`.old`를 확인합니다.

| 플래그 | 기본값 | 설명 |
| --- | --- | --- |
| `--remote` | 꺼짐 | 서버를 읽기 전용으로 진단. 프로필 필요 |

`-c`를 쓸 때도 프로필이 필요합니다. `doctor`는 `build`, `after`, `health.command`를 실행하지 않습니다.

```sh
wherry doctor
wherry doctor prod
wherry doctor prod --remote
```

실패한 항목이 있으면 종료 코드는 1입니다. 경고만 있으면 0입니다.

## dry-run

`wherry deploy <profile> --dry-run`은 서버를 변경하지 않지만 다음 작업은 실제로 실행합니다.

- `git fetch`를 포함한 git 상태 확인 (pull은 하지 않음)
- `build`
- 대상과 잠금 상태를 읽는 SSH 접속
- `rsync --dry-run`
- `log`를 설정한 경우 로컬 로그 기록과 오래된 로그 삭제

백업, 교체, `after`, 헬스 체크는 건너뜁니다. 화면에는 파일 목록이 아니라 rsync 출력의 줄 수만 표시합니다. 목록을 보려면 [`log`](./configuration.ko.md#log)를 설정하고 `dry-run-*.log` 파일을 여세요.

## CI와 비대화형 실행

터미널이 아닌 환경에서 `--yes` 없이 `deploy`나 `rollback`을 실행하면 취소되고 종료 코드는 1입니다. `--yes`를 붙이면 유일한 확인 절차가 생략됩니다.

서버 정보는 환경 변수가 아니라 `.env.<profile>`에서만 읽으므로 job에서 [이 파일을 만드세요](./configuration.ko.md#값의-출처). SSH는 batch mode로 접속하므로 키는 입력 없이 사용할 수 있어야 하고 호스트 키가 이미 등록되어 있어야 합니다.

## 종료 코드

| 코드 | 의미 |
| --- | --- |
| 0 | 성공 |
| 1 | 실패, 중단 또는 취소 |
| 2 | 잘못된 인자 |
| 3 | 서버 상태를 알 수 없음. 직접 확인해야 합니다 |

## 언어와 색상

`--locale`을 지정하면 그 언어를 사용합니다. 지정하지 않으면 `WHERRY_LANG`, `LC_ALL`, `LANG` 중 값이 있는 첫 번째를 따릅니다. 값이 `ko`로 시작하면 한국어, 그 밖에는 영어입니다.

색상은 터미널에서만 사용합니다. `NO_COLOR`를 설정하면 끕니다.

## 복구

**남은 `wherry.lock`.** 배포나 롤백이 "다른 배포가 진행 중입니다 (잠금이 걸려 있음)" 메시지와 함께 중단됩니다. 실행 중인 작업이 없는지 확인한 뒤 wherry가 출력한 `rm -rf` 명령을 실행하세요. `wherry doctor <profile> --remote`로도 확인할 수 있습니다. 잠금을 만들 수 없을 때도 같은 메시지가 나오므로 부모 폴더의 쓰기 권한도 확인하세요.

**종료 코드 3.** wherry가 결과를 확인하지 못한 상태이며 잠금은 그대로 남습니다. 서버에서 대상, `<target>.old`, `<target>.tmp`를 확인하세요. 필요하면 대상을 복구하고(복구 명령이 출력된 경우 그 명령 사용) 잠금을 삭제하세요.
