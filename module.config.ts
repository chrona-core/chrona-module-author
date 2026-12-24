export const moduleConfig = {
  "manifestVersion": 1,
  "version": "0.1.0",
  "provides": {
    "workspace": "1.0.0"
  },
  "requires": {
    "kernel.modules": "^1.0.0"
  },
  "optional": {
    "qq.channels": "^1.0.0",
    "web.pages": "^1.0.0"
  },
  "name": "author",
  "description": "Guides the current Agent, opens app Git workspaces, imports exact commits or selected material, exports complete material versions, and forwards kernel receipts.",
  "entry": "index.ts",
  "content": true,
  "activated": true,
  "admin": true,
  "uses": [
    "modules.*",
    "qq.observation-points",
    "web.catalog",
    "workspace-local.calls"
  ],
  "effects": [],
  "data": {
    "schema": 1
  },
  "tests": [
    "test.ts"
  ],
  "tools": [
    {
      "name": "observation-points",
      "contract": "workspace",
      "agentTool": false,
      "description": "Read the approved QQ pilot observation inventory for the supplied exact active version.",
      "visibility": [
        "modules"
      ],
      "readOnly": true,
      "parameters": {
        "type": "object",
        "properties": {
          "moduleId": {
            "type": "string"
          },
          "hash": {
            "type": "string"
          }
        },
        "required": [
          "moduleId",
          "hash"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "json": {
            "type": "string"
          }
        },
        "required": [
          "json"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "template",
      "description": "Create a new app. For changes to an existing app use checkout. Identify outcomes and exclusions from the conversation; clarify only material ambiguity. Use variant: page for a Web UI, tool for headless use. Set to to a new absolute workspace directory or omit for inline files. Follow next in order; the sample is not the deliverable.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "to": {
            "type": "string",
            "description": "New absolute directory in the task workspace"
          },
          "name": {
            "type": "string",
            "description": "Lowercase application name such as read-later. Use 2–41 letters, digits or hyphens, starting with a letter."
          },
          "description": {
            "type": "string",
            "description": "Short description of what the application does."
          },
          "variant": {
            "type": "string",
            "enum": [
              "tool",
              "page"
            ]
          }
        },
        "required": [
          "name",
          "description"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "kind": {
            "const": "module-template"
          },
          "name": {
            "type": "string"
          },
          "path": {
            "type": "string"
          },
          "files": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "path": {
                  "type": "string"
                },
                "content": {
                  "type": "string"
                }
              },
              "required": [
                "path"
              ],
              "additionalProperties": false
            }
          },
          "next": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "kind",
          "name",
          "files",
          "next"
        ],
        "additionalProperties": false
      },
      "agentTool": true
    },
    {
      "name": "write",
      "contract": "workspace",
      "agentTool": false,
      "description": "Write UTF-8 source text under sources/<workspace>/file. Maximum 64 KiB per file. Rejects symlinks, hard links and special files.",
      "visibility": [
        "modules",
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "content": {
            "type": "string"
          }
        },
        "required": [
          "path",
          "content"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "size": {
            "type": "integer"
          }
        },
        "required": [
          "path",
          "size"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "read",
      "contract": "workspace",
      "agentTool": false,
      "description": "Read a UTF-8 source or staged file in a bounded range. Offsets and limit count UTF-16 code units; limit is 1–2000. Rejects files over 64 KiB.",
      "visibility": [
        "modules",
        "owner"
      ],
      "idempotent": true,
      "parameters": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "offset": {
            "type": "number"
          },
          "limit": {
            "type": "number"
          }
        },
        "required": [
          "path"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "size": {
            "type": "integer"
          },
          "offset": {
            "type": "integer"
          },
          "nextOffset": {
            "type": "integer"
          },
          "eof": {
            "type": "boolean"
          },
          "content": {
            "type": "string"
          }
        },
        "required": [
          "path",
          "size",
          "offset",
          "nextOffset",
          "eof",
          "content"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "list",
      "contract": "workspace",
      "agentTool": false,
      "description": "List a source or package directory (maximum 200 entries, 16 KiB output). Use path '' or '.' for the public root; missing paths return not_found. Unsafe entries fail the operation.",
      "visibility": [
        "modules",
        "owner"
      ],
      "idempotent": true,
      "parameters": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          }
        },
        "required": [
          "path"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "entries": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string"
                },
                "kind": {
                  "enum": [
                    "file",
                    "directory"
                  ]
                }
              },
              "required": [
                "name",
                "kind"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "path",
          "entries"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "stage",
      "agentTool": false,
      "description": "Coordinator tool to freeze a package for staged review. Use from=sources/<name> and to=packages/<name>. Set requestKey for a new app admission, or keep the upgrade admissionId from author.source and omit requestKey. PLAN.md and observation-declarations.json are optional. Foreground authoring can use author.submit directly.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "requestKey": {
                "type": "string"
              },
              "material": {
                "type": "object",
                "properties": {
                  "from": {
                    "type": "string"
                  },
                  "source": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "artifacts": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "path": {
                          "type": "string"
                        },
                        "executable": {
                          "type": "boolean"
                        }
                      },
                      "required": [
                        "path"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "build": {
                    "type": "object",
                    "properties": {
                      "commands": {
                        "type": "array",
                        "items": {
                          "type": "string"
                        }
                      },
                      "toolchain": {
                        "type": "string"
                      },
                      "target": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "commands",
                      "toolchain",
                      "target"
                    ],
                    "additionalProperties": false
                  }
                },
                "required": [
                  "from",
                  "source",
                  "build"
                ],
                "additionalProperties": false
              },
              "name": {
                "type": "string"
              },
              "from": {
                "type": "string"
              },
              "to": {
                "type": "string"
              },
              "provenance": {
                "anyOf": [
                  {
                    "type": "object",
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "local"
                        ]
                      },
                      "label": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "kind",
                      "label"
                    ],
                    "additionalProperties": false
                  },
                  {
                    "type": "object",
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "kernel-source"
                        ]
                      },
                      "moduleId": {
                        "type": "string"
                      },
                      "hash": {
                        "type": "string"
                      },
                      "materialDigest": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "kind",
                      "moduleId",
                      "hash",
                      "materialDigest"
                    ],
                    "additionalProperties": false
                  }
                ]
              }
            },
            "required": [
              "name",
              "from",
              "to",
              "provenance"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "input"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string"
          },
          "dir": {
            "type": "string"
          },
          "admissionId": {
            "type": "string"
          },
          "admission": {
            "type": "object",
            "additionalProperties": true
          },
          "metadata": {
            "type": "string"
          },
          "files": {
            "type": "integer"
          },
          "bytes": {
            "type": "integer"
          },
          "materialDigest": {
            "type": "string"
          },
          "receipt": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string"
              },
              "dir": {
                "type": "string"
              },
              "materialDigest": {
                "type": "string"
              },
              "admission": {
                "type": "object",
                "additionalProperties": true
              }
            },
            "required": [
              "name",
              "dir",
              "materialDigest"
            ],
            "additionalProperties": false
          },
          "checks": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string"
                },
                "ok": {
                  "type": "boolean"
                },
                "detail": {
                  "type": "string"
                }
              },
              "required": [
                "name",
                "ok"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "name",
          "dir",
          "metadata",
          "files",
          "bytes",
          "materialDigest",
          "checks"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "source",
      "agentTool": false,
      "description": "Open the exact admitted baseline with format: git, or export its material to a new sources/<workspace>. Supply admissionId or provide name and requestKey to request admission. Material export optionally copies to a new absolute workspace.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "admissionId": {
                "type": "string"
              },
              "name": {
                "type": "string"
              },
              "requestKey": {
                "type": "string"
              },
              "moduleId": {
                "type": "string"
              },
              "hash": {
                "type": "string"
              },
              "format": {
                "type": "string",
                "enum": [
                  "git"
                ]
              },
              "workspace": {
                "type": "string",
                "description": "Optional new absolute workspace for material export. Omit for Git."
              },
              "to": {
                "type": "string",
                "description": "Required destination sources/<workspace> for material export. Omit for Git."
              }
            },
            "required": [
              "moduleId",
              "hash"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "input"
        ]
      },
      "output": {
        "type": "object",
        "additionalProperties": true
      }
    },
    {
      "name": "checkout",
      "agentTool": true,
      "description": "Modify the existing app in place. Resolve activeHash with modules.list. Open its persistent workspace with to: git, or export the exact active version into a new sources/<workspace>. Compare the latest request with existing flows, tests and stored data. Clarify consequential ambiguity. Test changes with prior data and preserve unrelated behavior.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "moduleId": {
            "type": "string",
            "description": "Required application ID from modules.list, for example the id of the mail-review application."
          },
          "hash": {
            "type": "string",
            "description": "Required full 64-character activeHash from modules.list for this application."
          },
          "to": {
            "type": "string",
            "description": "Set to git to open the app's Git repository, or supply a new Chrona-internal relative source path such as sources/mail-review for material export."
          },
          "workspace": {
            "type": "string",
            "description": "Optional new absolute host workspace directory for material export, for example /home/dev/work/mail-review. Omit for Git."
          }
        },
        "required": [
          "moduleId",
          "hash",
          "to"
        ]
      },
      "output": {
        "type": "object",
        "additionalProperties": true
      }
    },
    {
      "name": "submit",
      "description": "Compare actual results with the latest user request and exclusions. Record delivered behavior in item.intent.changes and retained behavior in preserves. Submit an exact Git commit via item.commit or selected files via material.from (absolute host build directory). On local failure use author.validate with the same material, name, path=item.dir, materialDigest and diagnostics.nextOffset as diagnosticOffset. Use wait to follow the receipt; submission is not activation.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "item": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "description": "Lowercase kebab-case application name matching module.json.name. Use 2–41 letters, digits or hyphens and start with a letter, e.g. expense-ledger."
              },
              "dir": {
                "type": "string",
                "description": "For selected files use a fresh sources/<workspace> per revision, distinct from checkout.to. Reuse it only to retry identical material. For a commit already in the app's Git repository use sources/<app-name>. For a Git import, supply the absolute path to the local checkout or bare repository."
              },
              "commit": {
                "type": "string",
                "description": "Full lowercase SHA-1 or SHA-256 Git commit ID. Omit material when using it."
              },
              "intent": {
                "type": "object",
                "description": "List user-visible changes and, optionally, preserved behavior.",
                "properties": {
                  "changes": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    },
                    "description": "List the user-visible changes this candidate makes."
                  },
                  "prepare": {
                    "type": "object",
                    "description": "Approve material without activation. For a Git page select the approved target Web hash.",
                    "properties": { "web": { "type": "string" } },
                    "additionalProperties": false
                  },
                  "preserves": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    },
                    "description": "List existing behavior and data the candidate must preserve."
                  }
                },
                "required": [
                  "changes"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "name",
              "dir",
              "intent"
            ],
            "additionalProperties": false
          },
          "material": {
            "type": "object",
            "description": "Select source files and generated artifacts from the local workspace. Required when item.commit is omitted.",
            "properties": {
              "from": {
                "type": "string",
                "description": "Normalized absolute path to the local workspace build directory."
              },
              "source": {
                "type": "array",
                "description": "Select file paths relative to material.from without a leading ./, including module.json.",
                "items": {
                  "type": "string"
                }
              },
              "artifacts": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "path": {
                      "type": "string"
                    },
                    "executable": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "path"
                  ],
                  "additionalProperties": false
                },
                "description": "Select generated files such as dist/page.js by relative path. Set executable for executable files."
              },
              "build": {
                "type": "object",
                "properties": {
                  "commands": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "toolchain": {
                    "type": "string"
                  },
                  "target": {
                    "type": "string"
                  }
                },
                "required": [
                  "commands",
                  "toolchain",
                  "target"
                ],
                "additionalProperties": false,
                "description": "Record the commands, toolchain and target used to build this material."
              }
            },
            "required": [
              "from",
              "source",
              "build"
            ],
            "additionalProperties": false
          },
          "requestKey": {
            "type": "string",
            "description": "Stable key for this exact submission. Omit to derive it from the target and selected material or Git commit and directory. If the outcome is uncertain, query author.receipt using the original key."
          },
          "wait": {
            "type": "integer",
            "minimum": 0,
            "maximum": 60,
            "description": "Maximum seconds to wait after submission for approval to be requested, activation or rejection. Omit or pass 0 to return immediately. A shorter call deadline can end the wait early."
          }
        },
        "required": [
          "item"
        ]
      },
      "output": {
        "anyOf": [
          {
            "type": "object",
            "description": "Raw kernel candidate receipt.",
            "properties": {
              "receiptId": {
                "type": "string"
              }
            },
            "required": [
              "receiptId"
            ],
            "additionalProperties": true
          },
          {
            "type": "object",
            "properties": {
              "status": {
                "const": "validation_failed"
              },
              "path": {
                "type": "string"
              },
              "materialDigest": {
                "type": "string"
              },
              "checks": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "name": {
                      "type": "string"
                    },
                    "ok": {
                      "const": false
                    },
                    "detail": {
                      "type": "string"
                    },
                    "guidance": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "name",
                    "ok"
                  ],
                  "additionalProperties": false
                }
              },
              "diagnostics": {
                "type": "object",
                "properties": {
                  "total": {
                    "type": "integer"
                  },
                  "shown": {
                    "type": "integer"
                  },
                  "omitted": {
                    "type": "integer"
                  },
                  "offset": {
                    "type": "integer"
                  },
                  "nextOffset": {
                    "type": [
                      "integer",
                      "null"
                    ]
                  },
                  "items": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "file": {
                          "type": [
                            "string",
                            "null"
                          ]
                        },
                        "line": {
                          "type": [
                            "integer",
                            "null"
                          ]
                        },
                        "column": {
                          "type": [
                            "integer",
                            "null"
                          ]
                        },
                        "code": {
                          "type": "integer"
                        },
                        "message": {
                          "type": "string"
                        },
                        "messageTruncated": {
                          "const": true
                        }
                      },
                      "required": [
                        "file",
                        "line",
                        "column",
                        "code",
                        "message"
                      ],
                      "additionalProperties": false
                    }
                  }
                },
                "required": [
                  "total",
                  "shown",
                  "omitted",
                  "offset",
                  "nextOffset",
                  "items"
                ],
                "additionalProperties": false
              },
              "tests": {
                "type": "object",
                "properties": {
                  "ran": {
                    "type": "boolean"
                  },
                  "ok": {
                    "type": [
                      "boolean",
                      "null"
                    ]
                  },
                  "exitCode": {
                    "type": [
                      "integer",
                      "null"
                    ]
                  },
                  "output": {
                    "type": "string"
                  },
                  "reason": {
                    "type": [
                      "string",
                      "null"
                    ]
                  }
                },
                "required": [
                  "ran",
                  "ok",
                  "exitCode",
                  "output",
                  "reason"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "status",
              "path",
              "materialDigest",
              "checks",
              "diagnostics",
              "tests"
            ],
            "additionalProperties": false
          }
        ]
      },
      "agentTool": true
    },
    {
      "name": "submit-admitted",
      "contract": "workspace",
      "agentCallable": false,
      "description": "Submit an exact Git commit or material under an existing admission. Returns a durable receipt. If selected material fails local checks, use author.validate with path=item.dir, name=item.name, the same material, the returned materialDigest and diagnosticOffset=diagnostics.nextOffset.",
      "visibility": [
        "modules",
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "admissionId": {
            "type": "string",
            "description": "Existing kernel admission ID for this application and exact baseline."
          },
          "requestKey": {
            "type": "string",
            "description": "Stable key for this exact admitted submission. Reuse it when looking up the receipt."
          },
          "item": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "description": "Lowercase kebab-case application name matching module.json.name. Use 2–41 letters, digits or hyphens and start with a letter, e.g. expense-ledger."
              },
              "dir": {
                "type": "string",
                "description": "Exact staged package source (packages/<stage>/source) or Author source directory (sources/<workspace>). For a Git import, use the absolute path to the local checkout or bare repository."
              },
              "commit": {
                "type": "string",
                "description": "Full lowercase SHA-1 or SHA-256 Git commit ID. Omit material and materialDigest when using it."
              },
              "materialDigest": {
                "type": "string",
                "description": "Exact digest returned by Author for fixed material. Author checks the digest when selected workspace files are supplied."
              },
              "intent": {
                "type": "object",
                "description": "List user-visible changes and, optionally, preserved behavior.",
                "properties": {
                  "changes": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    },
                    "description": "List the user-visible changes this candidate makes."
                  },
                  "prepare": {
                    "type": "object",
                    "description": "Approve material without activation. For a Git page select the approved target Web hash.",
                    "properties": { "web": { "type": "string" } },
                    "additionalProperties": false
                  },
                  "preserves": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    },
                    "description": "List existing behavior and data the candidate must preserve."
                  }
                },
                "required": [
                  "changes"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "name",
              "dir",
              "intent"
            ],
            "additionalProperties": false
          },
          "material": {
            "type": "object",
            "description": "Select local workspace material. Omit to submit an existing staged material or Git commit.",
            "properties": {
              "from": {
                "type": "string",
                "description": "Normalized absolute path to the local workspace build directory."
              },
              "source": {
                "type": "array",
                "description": "Select file paths relative to material.from without a leading ./, including module.json.",
                "items": {
                  "type": "string"
                }
              },
              "artifacts": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "path": {
                      "type": "string"
                    },
                    "executable": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "path"
                  ],
                  "additionalProperties": false
                },
                "description": "Select generated files such as dist/page.js by relative path. Set executable for executable files."
              },
              "build": {
                "type": "object",
                "properties": {
                  "commands": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "toolchain": {
                    "type": "string"
                  },
                  "target": {
                    "type": "string"
                  }
                },
                "required": [
                  "commands",
                  "toolchain",
                  "target"
                ],
                "additionalProperties": false,
                "description": "Record the commands, toolchain and target used to build this material."
              }
            },
            "required": [
              "from",
              "source",
              "build"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "admissionId",
          "requestKey",
          "item"
        ]
      },
      "output": {
        "anyOf": [
          {
            "type": "object",
            "description": "Raw kernel candidate receipt.",
            "properties": {
              "receiptId": {
                "type": "string"
              }
            },
            "required": [
              "receiptId"
            ],
            "additionalProperties": true
          },
          {
            "type": "object",
            "properties": {
              "status": {
                "const": "validation_failed"
              },
              "path": {
                "type": "string"
              },
              "materialDigest": {
                "type": "string"
              },
              "checks": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "name": {
                      "type": "string"
                    },
                    "ok": {
                      "const": false
                    },
                    "detail": {
                      "type": "string"
                    },
                    "guidance": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "name",
                    "ok"
                  ],
                  "additionalProperties": false
                }
              },
              "diagnostics": {
                "type": "object",
                "properties": {
                  "total": {
                    "type": "integer"
                  },
                  "shown": {
                    "type": "integer"
                  },
                  "omitted": {
                    "type": "integer"
                  },
                  "offset": {
                    "type": "integer"
                  },
                  "nextOffset": {
                    "type": [
                      "integer",
                      "null"
                    ]
                  },
                  "items": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "file": {
                          "type": [
                            "string",
                            "null"
                          ]
                        },
                        "line": {
                          "type": [
                            "integer",
                            "null"
                          ]
                        },
                        "column": {
                          "type": [
                            "integer",
                            "null"
                          ]
                        },
                        "code": {
                          "type": "integer"
                        },
                        "message": {
                          "type": "string"
                        },
                        "messageTruncated": {
                          "const": true
                        }
                      },
                      "required": [
                        "file",
                        "line",
                        "column",
                        "code",
                        "message"
                      ],
                      "additionalProperties": false
                    }
                  }
                },
                "required": [
                  "total",
                  "shown",
                  "omitted",
                  "offset",
                  "nextOffset",
                  "items"
                ],
                "additionalProperties": false
              },
              "tests": {
                "type": "object",
                "properties": {
                  "ran": {
                    "type": "boolean"
                  },
                  "ok": {
                    "type": [
                      "boolean",
                      "null"
                    ]
                  },
                  "exitCode": {
                    "type": [
                      "integer",
                      "null"
                    ]
                  },
                  "output": {
                    "type": "string"
                  },
                  "reason": {
                    "type": [
                      "string",
                      "null"
                    ]
                  }
                },
                "required": [
                  "ran",
                  "ok",
                  "exitCode",
                  "output",
                  "reason"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "status",
              "path",
              "materialDigest",
              "checks",
              "diagnostics",
              "tests"
            ],
            "additionalProperties": false
          }
        ]
      },
      "agentTool": false
    },
    {
      "name": "receipt",
      "description": "Read the exact kernel candidate receipt. Preserves unknown and errors, performs no retry, never selects latest.",
      "visibility": [
        "owner"
      ],
      "idempotent": true,
      "parameters": {
        "type": "object",
        "properties": {
          "receiptId": {
            "type": "string",
            "description": "Exact receipt ID returned by Author. Supply it by itself."
          },
          "requestKey": {
            "type": "string",
            "description": "Original submission request key. Use it when the receipt ID is unknown."
          },
          "admissionId": {
            "type": "string",
            "description": "Original admission ID. Pair it with requestKey to look up an admitted submission."
          }
        },
        "required": []
      },
      "output": {
        "type": "object",
        "additionalProperties": true
      },
      "agentTool": true
    },
    {
      "name": "import",
      "agentTool": false,
      "description": "Copy selected source and binary artifacts from a trusted-local project directory into sources/<workspace>. Input JSON: {from,to,source:[...],artifacts?:[...],build?:...,overwrite?:boolean}. Set overwrite:true to replace an existing workspace.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "from": {
                "type": "string"
              },
              "to": {
                "type": "string"
              },
              "source": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "artifacts": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "path": {
                      "type": "string"
                    },
                    "executable": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "path"
                  ],
                  "additionalProperties": false
                }
              },
              "build": {
                "type": "object",
                "properties": {
                  "commands": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "toolchain": {
                    "type": "string"
                  },
                  "target": {
                    "type": "string"
                  }
                },
                "required": [
                  "commands",
                  "toolchain",
                  "target"
                ],
                "additionalProperties": false
              },
              "overwrite": {
                "type": "boolean"
              }
            },
            "required": [
              "from",
              "to",
              "source",
              "artifacts",
              "build"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "input"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "record": {
            "type": "string"
          },
          "files": {
            "type": "integer"
          },
          "bytes": {
            "type": "integer"
          },
          "materialDigest": {
            "type": "string"
          }
        },
        "required": [
          "path",
          "record",
          "files",
          "bytes",
          "materialDigest"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "export",
      "agentTool": false,
      "description": "Copy a complete own version including binary bytes and executable modes into a trusted-local absolute directory. For updates first use author.source for the exact admitted baseline. Optional overwrite: true replaces that destination after staging; no caller/Run authority.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "input": {
            "type": "object",
            "properties": {
              "path": {
                "type": "string"
              },
              "to": {
                "type": "string"
              },
              "overwrite": {
                "type": "boolean"
              }
            },
            "required": [
              "path",
              "to"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "input"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string"
          },
          "to": {
            "type": "string"
          },
          "files": {
            "type": "integer"
          },
          "bytes": {
            "type": "integer"
          },
          "materialDigest": {
            "type": "string"
          }
        },
        "required": [
          "path",
          "to",
          "files",
          "bytes",
          "materialDigest"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "validate",
      "description": "Check entry, manifest, lockfiles, TypeScript and page bundles in a disposable snapshot. Passing does not prove user requirements: test actual outputs and state through the requested interfaces. Does not publish. For rejected submissions supply path=item.dir, name=item.name, the same material, returned materialDigest and diagnosticOffset=diagnostics.nextOffset. Frozen installs: 120s; tests: 30s and 8 KiB output.",
      "visibility": [
        "owner"
      ],
      "idempotent": false,
      "parameters": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string",
            "description": "Author workspace path such as sources/expense-ledger or packages/expense-ledger/source."
          },
          "runTests": {
            "type": "boolean",
            "description": "Run the application's declared tests. Defaults to true for stored material and false for selected workspace files."
          },
          "diagnosticOffset": {
            "type": "integer",
            "minimum": 0,
            "description": "Zero-based TypeScript diagnostic offset. Omit for the first page. Use diagnostics.nextOffset for the next page."
          },
          "name": {
            "type": "string",
            "description": "Application name from item.name. Required with a local workspace material selection."
          },
          "materialDigest": {
            "type": "string",
            "description": "Optional digest from the submission rejection. Use with material to require the same selected bytes."
          },
          "material": {
            "type": "object",
            "description": "Same local workspace selection used for submit. Checks the exact selection without copying it into path.",
            "properties": {
              "from": {
                "type": "string",
                "description": "Normalized absolute path to the local workspace build directory."
              },
              "source": {
                "type": "array",
                "description": "Select file paths relative to material.from without a leading ./, including module.json.",
                "items": {
                  "type": "string"
                }
              },
              "artifacts": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "path": {
                      "type": "string"
                    },
                    "executable": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "path"
                  ],
                  "additionalProperties": false
                },
                "description": "Select generated files such as dist/page.js by relative path. Set executable for executable files."
              },
              "build": {
                "type": "object",
                "properties": {
                  "commands": {
                    "type": "array",
                    "items": {
                      "type": "string"
                    }
                  },
                  "toolchain": {
                    "type": "string"
                  },
                  "target": {
                    "type": "string"
                  }
                },
                "required": [
                  "commands",
                  "toolchain",
                  "target"
                ],
                "additionalProperties": false,
                "description": "Record the commands, toolchain and target used to build this material."
              }
            },
            "required": [
              "from",
              "source",
              "build"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "path"
        ]
      },
      "output": {
        "type": "object",
        "properties": {
          "ok": {
            "type": "boolean"
          },
          "path": {
            "type": "string"
          },
          "checks": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string"
                },
                "ok": {
                  "type": "boolean"
                },
                "detail": {
                  "type": "string"
                },
                "guidance": {
                  "type": "string"
                }
              },
              "required": [
                "name",
                "ok"
              ],
              "additionalProperties": false
            }
          },
          "tests": {
            "type": "object",
            "properties": {
              "ran": {
                "type": "boolean"
              },
              "ok": {
                "type": [
                  "boolean",
                  "null"
                ]
              },
              "exitCode": {
                "type": [
                  "integer",
                  "null"
                ]
              },
              "output": {
                "type": "string"
              },
              "reason": {
                "type": [
                  "string",
                  "null"
                ]
              }
            },
            "required": [
              "ran",
              "ok",
              "exitCode",
              "output",
              "reason"
            ],
            "additionalProperties": false
          },
          "materialDigest": {
            "type": [
              "string",
              "null"
            ]
          },
          "diagnostics": {
            "type": "object",
            "properties": {
              "total": {
                "type": "integer"
              },
              "shown": {
                "type": "integer"
              },
              "omitted": {
                "type": "integer"
              },
              "offset": {
                "type": "integer"
              },
              "nextOffset": {
                "type": [
                  "integer",
                  "null"
                ]
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "file": {
                      "type": [
                        "string",
                        "null"
                      ]
                    },
                    "line": {
                      "type": [
                        "integer",
                        "null"
                      ]
                    },
                    "column": {
                      "type": [
                        "integer",
                        "null"
                      ]
                    },
                    "code": {
                      "type": "integer"
                    },
                    "message": {
                      "type": "string"
                    },
                    "messageTruncated": {
                      "const": true
                    }
                  },
                  "required": [
                    "file",
                    "line",
                    "column",
                    "code",
                    "message"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "total",
              "shown",
              "omitted",
              "offset",
              "nextOffset",
              "items"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "ok",
          "path",
          "checks",
          "tests",
          "materialDigest",
          "diagnostics"
        ],
        "additionalProperties": false
      },
      "agentTool": true
    }
  ],
  "metadata": {
    "schema": 1,
    "title": "Author",
    "titleZh": "应用开发",
    "description": "创建、检查和提交 Chrona 应用材料。",
    "descriptionEn": "Create, inspect, and submit Chrona application materials.",
    "category": "Developer tools",
    "categoryZh": "开发工具",
    "icon": "hammer"
  }
};
