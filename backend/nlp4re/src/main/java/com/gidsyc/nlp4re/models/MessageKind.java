package com.gidsyc.nlp4re.models;

import java.util.Set;

public final class MessageKind {
    public static final String REQUIREMENT = "REQUIREMENT";
    public static final String CHAT = "CHAT";
    public static final Set<String> ALL = Set.of(REQUIREMENT, CHAT);

    private MessageKind() {}
}
